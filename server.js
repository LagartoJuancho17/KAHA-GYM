import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { MercadoPagoConfig, Preference, Payment } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';
import { normalizeArgPhone, isSendablePhone } from './services/notify/phone.js';
import { createPaymentReceiptHandler } from './services/notify/paymentReceipt.js';
import { createReceiptAuth } from './services/notify/receiptAuth.js';
import { normalizarSupabaseUrl } from './services/supabase/baseUrl.js';
import { verifyWebhookChallenge } from './services/notify/webhook.js';

// Load environment variables from .env
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());

// Initialize Supabase Client
// La URL se normaliza porque en producción viene con "/rest/v1" pegado y
// supabase-js lo vuelve a agregar: la API respondía PGRST125 y fallaba TODA
// operación del servidor contra Supabase. Ver services/supabase/baseUrl.js.
const supabaseUrl = normalizarSupabaseUrl(process.env.SUPABASE_URL);
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (process.env.SUPABASE_URL && supabaseUrl !== process.env.SUPABASE_URL.trim()) {
  console.warn(
    `>> [supabase] SUPABASE_URL venía como "${process.env.SUPABASE_URL}" y se normalizó a "${supabaseUrl}". ` +
    `Conviene dejar en la variable sólo el dominio.`
  );
}

const supabase = (supabaseUrl && supabaseServiceKey)
  ? createClient(supabaseUrl, supabaseServiceKey)
  : null;

// Sólo un administrador autenticado con Google puede disparar recibos.
const receiptAuth = createReceiptAuth();
app.post('/api/auth/google-receipts', receiptAuth.login);
app.post('/api/auth/google-receipts/logout', receiptAuth.logout);
app.post('/api/send-payment-receipt', receiptAuth.requireAdmin, createPaymentReceiptHandler({ db: supabase }));

// Sólo el host, nunca la clave: sirve para diagnosticar a qué proyecto pega el
// servidor sin exponer nada sensible.
const supabaseHost = (() => {
  try { return supabaseUrl ? new URL(supabaseUrl).host : null; } catch { return null; }
})();

// Expose the secure API endpoint for Mercado Pago Checkout Pro
app.post('/api/create-preference', async (req, res) => {
  try {
    const { amount, title, clientId } = req.body;
    const token = process.env.MP_ACCESS_TOKEN;

    if (!token) {
      return res.status(500).json({ error: 'Mercado Pago Access Token not configured on server.' });
    }

    // Determine the base origin of the client to redirect back and force HTTPS
    const origin = req.headers.referer || req.headers.origin || `http://localhost:${port}`;
    const urlObj = new URL(origin);
    const baseOrigin = urlObj.origin.replace(/^http:/, 'https:');

    console.log('>> [API server.js] Creando preferencia:', {
      amount,
      title,
      clientId,
      origin,
      baseOrigin,
      successUrl: `${baseOrigin}/?mp_status=success&clientId=${clientId}&amount=${amount}`
    });

    // Call Mercado Pago API securely using official SDK
    const client = new MercadoPagoConfig({ accessToken: token });
    const preferenceBuilder = new Preference(client);

    const result = await preferenceBuilder.create({
      body: {
        items: [
          {
            id: 'cuota-kaha',
            title: title || 'Pago de Cuota - KAHA GYM',
            unit_price: Number(amount),
            quantity: 1,
            currency_id: 'ARS'
          }
        ],
        back_urls: {
          success: `${baseOrigin}/?mp_status=success&clientId=${clientId}&amount=${amount}`,
          pending: `${baseOrigin}/?mp_status=pending&clientId=${clientId}`,
          failure: `${baseOrigin}/?mp_status=failure&clientId=${clientId}`
        },
        auto_return: 'approved',
        notification_url: `${baseOrigin}/api/webhooks/mercadopago`,
        external_reference: clientId,
        metadata: {
          client_id: clientId,
          amount: Number(amount)
        }
      }
    });

    return res.status(201).json(result);
  } catch (err) {
    console.error('Error creating Mercado Pago preference:', err);
    return res.status(500).json({ error: err.message || 'Error processing request' });
  }
});

// Endpoint seguro para sincronizar comprobantes de facturación con Google Apps Script (evita bloqueos de CORS en el navegador)
app.post('/api/sync-sheets', async (req, res) => {
  try {
    const { webhookUrl, rows } = req.body;
    if (!webhookUrl || !webhookUrl.trim()) {
      return res.status(400).json({ error: 'Falta la URL del Webhook de Google Apps Script' });
    }

    console.log(`>> [sync-sheets] Enviando ${rows?.length || 0} filas de facturación a Google Apps Script...`);

    const response = await fetch(webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify({ rows: rows || [] })
    });

    const text = await response.text();
    console.log(`>> [sync-sheets] Respuesta de Google Apps Script (HTTP ${response.status}):`, text.slice(0, 150));

    if (response.status === 401 || text.includes('No se pudo abrir el archivo') || text.includes('ServiceLogin')) {
      return res.status(401).json({
        error: 'Google Apps Script requiere autorizar los permisos ("Ejecutar" en el editor de Apps Script) y acceso configurado en "Cualquier persona".'
      });
    }

    return res.status(200).json({ ok: true, status: response.status, responseText: text });
  } catch (err) {
    console.error('>> [sync-sheets] Error de red:', err);
    return res.status(500).json({ error: err.message || 'Error al conectar con Google Apps Script' });
  }
});

// Webhook endpoint to receive asynchronous updates from Mercado Pago
app.post('/api/webhooks/mercadopago', async (req, res) => {
  try {
    const payload = req.body;
    console.log('>> [Webhook] Recibida notificación de Mercado Pago:', payload);

    const token = process.env.MP_ACCESS_TOKEN;
    if (payload.type === 'payment' && payload.data && payload.data.id) {
      const paymentId = payload.data.id;
      console.log(`>> [Webhook] Consultando detalles para pago ID: ${paymentId}`);

      const clientConfig = new MercadoPagoConfig({ accessToken: token });
      const paymentBuilder = new Payment(clientConfig);

      try {
        const paymentData = await paymentBuilder.get({ id: paymentId });
        const { status, status_detail, external_reference, metadata } = paymentData;

        console.log('>> [Webhook] Detalle de Pago obtenido:', {
          status,
          status_detail,
          external_reference,
          metadata
        });

        // If the payment is approved, proceed to sync with database
        if (status === 'approved' && external_reference) {
          const clientId = external_reference;
          const amount = metadata && metadata.amount ? Number(metadata.amount) : Number(paymentData.transaction_amount);

          if (supabase) {
            console.log(`>> [Webhook] Sincronizando pago de $${amount} para socio ${clientId} en Supabase...`);
            
            // 1. Fetch current client data
            const { data: client, error: clientErr } = await supabase
              .from('clientes')
              .select('id, nombre, apellido, email, deuda_acumulada, estado, ultimo_mes_pagado')
              .eq('id', clientId)
              .single();

            if (clientErr || !client) {
              console.error('>> [Webhook] Cliente no encontrado en DB o error:', clientErr);
            } else {
              const currentDebt = Number(client.deuda_acumulada);
              const nuevaDeuda = Math.max(0, currentDebt - amount);
              const nuevoEstado = nuevaDeuda === 0 ? 'ACTIVO' : 'CON_DEUDA';
              const mesActual = new Date().toISOString().slice(0, 7);
              const ultimoMes = (!client.ultimo_mes_pagado || mesActual > client.ultimo_mes_pagado)
                ? mesActual
                : client.ultimo_mes_pagado;

              // 2. Update client debt & status
              const { error: updateErr } = await supabase
                .from('clientes')
                .update({
                  deuda_acumulada: nuevaDeuda,
                  estado: nuevoEstado,
                  ultimo_mes_pagado: ultimoMes,
                  actualizado_at: new Date().toISOString()
                })
                .eq('id', clientId);

              if (updateErr) {
                console.error('>> [Webhook] Error actualizando cliente:', updateErr);
              } else {
                console.log('>> [Webhook] Cliente actualizado exitosamente.');
              }

              // 3. Register payment
              const { error: pagoErr } = await supabase
                .from('pagos')
                .insert({
                  cliente_id: clientId,
                  monto: amount,
                  medio_pago: 'MERCADO_PAGO',
                  mes_correspondiente: mesActual,
                  hash_transaccion: `MP-${paymentId}`,
                  creado_at: new Date().toISOString(),
                  fecha_pago: new Date().toISOString()
                });

              if (pagoErr) {
                console.error('>> [Webhook] Error insertando pago en DB:', pagoErr);
              } else {
                console.log('>> [Webhook] Pago registrado exitosamente en DB.');
              }

              // 4. Log audit log
              await supabase
                .from('logs_auditoria')
                .insert({
                  accion: 'PAGO_WEBHOOK_REGISTRADO',
                  usuario_email: client.email,
                  detalles: {
                    cliente: `${client.nombre} ${client.apellido}`,
                    monto: amount,
                    pago_id: paymentId,
                    deuda_restante: nuevaDeuda
                  }
                });
            }
          } else {
            console.log('>> [Webhook] Supabase no está configurado. Sincronización omitida (se ejecutó localmente en el cliente).');
          }
        }
      } catch (fetchErr) {
        console.error('>> [Webhook] Error al consultar pago:', fetchErr.message);
      }
    }

    // Acknowledge webhook
    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('>> [Webhook] Error crítico procesando webhook:', err);
    return res.status(500).json({ error: err.message || 'Error processing webhook' });
  }
});

// -----------------------------------------------------------------------------
// Webhooks para Meta / WhatsApp Cloud API
// GET: Verificación del endpoint requerida por Meta for Developers
// POST: Recepción de eventos de mensajes y cambios de estado (sent, delivered, read)
// -----------------------------------------------------------------------------
app.get('/api/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || 'kaha_gym_meta_webhook_2026';

  const verification = verifyWebhookChallenge({ mode, token, challenge, expectedToken });
  if (verification.ok) {
    console.log('>> [Webhook WhatsApp] Verificación exitosa de Meta.');
    return res.status(200).send(verification.challenge);
  }

  console.warn('>> [Webhook WhatsApp] Verificación rechazada: token incorrecto o modo inválido.');
  return res.sendStatus(403);
});

app.post('/api/webhooks/whatsapp', (req, res) => {
  // Meta exige respuesta 200 OK inmediata
  res.status(200).send('EVENT_RECEIVED');

  try {
    const body = req.body;
    if (body?.object === 'whatsapp_business_account') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value;
          if (value?.statuses) {
            for (const s of value.statuses) {
              console.log(`>> [Webhook WhatsApp] Estado de mensaje ${s.id}: ${s.status} (destinatario: ${s.recipient_id})`);
            }
          }
          if (value?.messages) {
            for (const msg of value.messages) {
              console.log(`>> [Webhook WhatsApp] Mensaje recibido de ${msg.from}:`, msg.type === 'text' ? msg.text?.body : `[tipo: ${msg.type}]`);
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('>> [Webhook WhatsApp] Error procesando payload:', err);
  }
});


// -----------------------------------------------------------------------------
// Aviso al socio cuando lo dan de baja de una clase.
// Canal 1 (preferido): WhatsApp Business API oficial (plantilla "utility" de Meta).
// Canal 2 (respaldo):  email vía Resend, si no hay WhatsApp o el número no sirve.
// Todas las credenciales viven SOLO en env; nunca en el frontend ni en el repo.
//   WhatsApp: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
//             WHATSAPP_TEMPLATE_BAJA (def "baja_clase"), WHATSAPP_TEMPLATE_LANG (def "es_AR"),
//             WHATSAPP_API_VERSION (def "v21.0")
//   Email:    RESEND_API_KEY, RESEND_FROM
// -----------------------------------------------------------------------------

// Texto seguro para parámetros de plantilla de WhatsApp (sin saltos ni espacios largos).
function paramSafe(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

// Envía la plantilla de baja por WhatsApp Cloud API. Devuelve { ok, id } o { ok:false, detail }.
async function enviarWhatsappBaja({ telefono, nombreSocio, claseTxt }) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) return { ok: false, reason: 'sin_whatsapp_config' };

  const to = normalizeArgPhone(telefono);
  if (!isSendablePhone(to)) return { ok: false, reason: 'telefono_invalido' };

  const templateName = process.env.WHATSAPP_TEMPLATE_BAJA || 'baja_clase';
  const lang = process.env.WHATSAPP_TEMPLATE_LANG || 'es_AR';
  const version = process.env.WHATSAPP_API_VERSION || 'v21.0';

  const sendTo = async (recipient) => {
    const r = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'template',
        template: {
          name: templateName,
          language: { code: lang },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: paramSafe(nombreSocio) },
                { type: 'text', text: paramSafe(claseTxt) }
              ]
            }
          ]
        }
      })
    });
    const j = await r.json().catch(() => ({}));
    return { resp: r, data: j };
  };

  let { resp, data } = await sendTo(to);
  if (!resp.ok && data?.error?.code === 131030 && to.startsWith('549')) {
    ({ resp, data } = await sendTo(to.replace(/^549/, '54')));
  }
  if (!resp.ok) {
    console.error('>> [notify-baja] Error de WhatsApp:', JSON.stringify(data));
    return { ok: false, reason: 'whatsapp_error', detail: data };
  }
  const id = data && data.messages && data.messages[0] && data.messages[0].id;
  return { ok: true, id };
}

// Envía el aviso por email vía Resend. Devuelve { ok, id } o { ok:false, detail }.
async function enviarEmailBaja({ email, nombreSocio, claseTxt, motivo }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const esInvitado = cleanEmail.startsWith('invitado-') && cleanEmail.endsWith('@kaha.com');
  const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail);
  if (!emailValido || esInvitado) return { ok: false, reason: 'sin_email_valido' };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, reason: 'sin_api_key' };

  const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';
  const motivoLinea = motivo ? `<p style="margin:0 0 16px;color:#3f3f46;font-size:14px;">Motivo: ${motivo}</p>` : '';

  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f2;font-family:Inter,Arial,sans-serif;">
      <div style="max-width:520px;margin:0 auto;padding:24px;">
        <div style="background:#18181b;border-radius:20px;padding:24px 24px 20px;">
          <div style="color:#c8f63e;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;font-family:monospace;">KAHA GYM</div>
          <h1 style="color:#fff;margin:6px 0 0;font-size:20px;font-weight:800;">Baja de una clase</h1>
        </div>
        <div style="background:#fff;border:1px solid #e7e7e4;border-top:none;border-radius:0 0 20px 20px;padding:24px;">
          <p style="margin:0 0 14px;color:#18181b;font-size:15px;">${nombreSocio}, te avisamos que fuiste dado/a de baja de la siguiente clase:</p>
          <div style="background:#f7ffe3;border:1px solid #dcfd85;border-radius:14px;padding:14px 16px;margin:0 0 16px;">
            <div style="color:#3b4e17;font-size:18px;font-weight:800;">${claseTxt}</div>
          </div>
          ${motivoLinea}
          <p style="margin:0 0 20px;color:#52525b;font-size:14px;line-height:1.5;">Si creés que es un error o querés reprogramar tu horario, respondé este mail o escribinos por WhatsApp y lo resolvemos.</p>
          <p style="margin:0;color:#a1a1aa;font-size:12px;">— Equipo KAHA GYM</p>
        </div>
      </div>
    </body></html>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [cleanEmail], subject: `Baja de ${claseTxt} — KAHA GYM`, html })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error('>> [notify-baja] Error de Resend:', data);
    return { ok: false, reason: 'resend_error', detail: data };
  }
  return { ok: true, id: data.id };
}

// Envía el aviso de confirmación de turno desde Lista de Espera por email vía Resend.
async function enviarEmailAltaWaitlist({ email, nombreSocio, claseTxt }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const esInvitado = cleanEmail.startsWith('invitado-') && cleanEmail.endsWith('@kaha.com');
  const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail);
  if (!emailValido || esInvitado) return { ok: false, reason: 'sin_email_valido' };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, reason: 'sin_api_key' };

  const from = process.env.RESEND_FROM || 'KAHA BOX <onboarding@resend.dev>';

  const html = `<!doctype html><html><body style="margin:0;background:#09090b;font-family:Inter,Arial,sans-serif;color:#f4f4f5;">
      <div style="max-width:540px;margin:0 auto;padding:24px;">
        <div style="background:#18181b;border:1px solid #27272a;border-radius:24px 24px 0 0;padding:32px 28px 24px;text-align:center;">
          <div style="display:inline-block;background:#c8f63e;color:#09090b;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:12px;font-family:monospace;">KAHA BOX</div>
          <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:900;letter-spacing:-0.03em;">🎉 ¡Lugar Confirmado!</h1>
          <p style="margin:8px 0 0;color:#a1a1aa;font-size:14px;">Se liberó un cupo en tu lista de espera</p>
        </div>
        <div style="background:#141416;border:1px solid #27272a;border-top:none;border-radius:0 0 24px 24px;padding:28px;">
          <p style="margin:0 0 16px;color:#e4e4e7;font-size:15px;line-height:1.5;">Hola <strong>${nombreSocio}</strong>, ¡excelentes noticias! Se liberó una vacante y fuiste promovido/a al siguiente turno:</p>
          <div style="background:#18181b;border:2px solid #c8f63e;border-radius:16px;padding:18px 20px;margin:0 0 20px;text-align:center;">
            <div style="color:#c8f63e;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;margin-bottom:4px;">Turno Asignado</div>
            <div style="color:#ffffff;font-size:20px;font-weight:900;letter-spacing:-0.02em;">${claseTxt}</div>
          </div>
          <p style="margin:0 0 24px;color:#a1a1aa;font-size:13px;line-height:1.6;">Ya podés ver tu turno confirmado ingresando a la app de <strong>KAHA BOX</strong>. Recordá que si por algún motivo no podés asistir, avisanos o date de baja para liberar el lugar a otro compañero.</p>
          <div style="text-align:center;margin:0 0 24px;">
            <a href="https://kaha.com.ar" style="display:inline-block;background:#c8f63e;color:#09090b;font-weight:900;font-size:14px;padding:12px 28px;border-radius:12px;text-decoration:none;letter-spacing:-0.01em;">Ingresar a la App</a>
          </div>
          <p style="margin:0;color:#71717a;font-size:12px;text-align:center;">— Equipo KAHA BOX</p>
        </div>
      </div>
    </body></html>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [cleanEmail], subject: `🎉 ¡Lugar confirmado! Turno asignado en ${claseTxt} — KAHA BOX`, html })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error('>> [notify-waitlist-alta] Error de Resend:', data);
    return { ok: false, reason: 'resend_error', detail: data };
  }
  return { ok: true, id: data.id };
}

app.post('/api/notify-waitlist-alta', async (req, res) => {
  try {
    const { email, telefono = '', nombre = '', dia = '', hora = '', fecha = '' } = req.body || {};

    const nombreSocio = String(nombre || '').trim() || 'Hola';
    const horaFmt = hora ? String(hora).slice(0, 5) : '';
    const fechaMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha || '').trim());
    const fechaFmt = fechaMatch ? `${fechaMatch[3]}/${fechaMatch[2]}` : '';
    const claseTxt = [dia, fechaFmt, horaFmt ? `${horaFmt} hs` : ''].filter(Boolean).join(' ') || 'tu clase';

    console.log(`>> [notify-waitlist-alta] Enviando confirmación a ${email} (${nombreSocio}) para ${claseTxt}`);

    const mail = await enviarEmailAltaWaitlist({ email, nombreSocio, claseTxt });
    return res.status(200).json({ sent: mail.ok, channel: 'email', id: mail.id, reason: mail.reason });
  } catch (err) {
    console.error('>> [notify-waitlist-alta] Error:', err);
    return res.status(500).json({ sent: false, reason: 'server_error', detail: err.message });
  }
});

app.post('/api/notify-baja', async (req, res) => {
  try {
    const { email, telefono = '', nombre = '', dia = '', hora = '', fecha = '', motivo = '' } = req.body || {};

    const nombreSocio = String(nombre || '').trim() || 'Hola';
    const horaFmt = hora ? String(hora).slice(0, 5) : '';
    // Si viene fecha (baja de una clase puntual desde la turnera), la mostramos DD/MM.
    // Si no, es la baja del horario fijo semanal (solo día + hora).
    const fechaMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha || '').trim());
    const fechaFmt = fechaMatch ? `${fechaMatch[3]}/${fechaMatch[2]}` : '';
    const claseTxt = [dia, fechaFmt, horaFmt ? `${horaFmt} hs` : ''].filter(Boolean).join(' ') || 'tu clase';

    // 1) WhatsApp primero (si está configurado y el número sirve).
    const wpp = await enviarWhatsappBaja({ telefono, nombreSocio, claseTxt });
    if (wpp.ok) {
      return res.status(200).json({ sent: true, channel: 'whatsapp', id: wpp.id });
    }

    // 2) Email de respaldo.
    const mail = await enviarEmailBaja({ email, nombreSocio, claseTxt, motivo });
    if (mail.ok) {
      return res.status(200).json({ sent: true, channel: 'email', id: mail.id, whatsapp_skip: wpp.reason });
    }

    return res.status(200).json({ sent: false, reason: mail.reason, whatsapp_skip: wpp.reason });
  } catch (err) {
    console.error('>> [notify-baja] Error:', err);
    return res.status(500).json({ sent: false, reason: 'server_error', detail: err.message });
  }
});

// Envía el correo mensual a un socio vía Resend
async function enviarEmailInicioMes({ email, nombreSocio, asunto, mensaje, cuerpo }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const esInvitado = cleanEmail.startsWith('invitado-') && cleanEmail.endsWith('@kaha.com');
  const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail);
  if (!emailValido || esInvitado) return { ok: false, reason: 'sin_email_valido' };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, reason: 'sin_api_key' };

  const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';
  const subject = asunto || '💚 ¡Comenzamos un nuevo mes en KAHA!';
  const contenido = (mensaje || cuerpo || '').trim();

  const html = `<!doctype html><html><body style="margin:0;background:#062319;font-family:Inter,Arial,sans-serif;color:#f4f4f5;">
    <div style="max-width:540px;margin:0 auto;padding:24px;">
      <div style="background:#043d2f;border:1px solid #059669;border-radius:24px 24px 0 0;padding:32px 28px 24px;text-align:center;">
        <div style="display:inline-block;background:#10b981;color:#043d2f;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:12px;font-family:monospace;">KAHA GYM</div>
        <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:900;letter-spacing:-0.03em;">¡Nuevo Mes de Entrenamiento! 💚</h1>
      </div>
      <div style="background:#064e3b;border:1px solid #059669;border-top:none;border-radius:0 0 24px 24px;padding:28px;">
        <div style="color:#ecfdf5;font-size:14px;line-height:1.7;white-space:pre-line;">
${contenido}
        </div>
        <div style="margin-top:28px;padding-top:20px;border-top:1px solid rgba(52,211,153,0.2);text-align:center;">
          <p style="margin:0;color:#6ee7b7;font-size:12px;">Equipo KAHA GYM — Entrená con nosotros</p>
        </div>
      </div>
    </div>
  </body></html>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [cleanEmail], subject, html })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error('>> [send-monthly-email] Error de Resend para', cleanEmail, data);
    return { ok: false, reason: 'resend_error', detail: data };
  }
  return { ok: true, id: data.id };
}

// Endpoint para envío masivo de email de inicio de mes
app.post('/api/send-monthly-email', async (req, res) => {
  try {
    const { asunto, mensaje, cuerpo, destinatarios = [] } = req.body || {};
    const contenidoMensaje = (mensaje || cuerpo || '').trim();

    if (!contenidoMensaje) {
      return res.status(400).json({ ok: false, error: 'Falta el cuerpo o mensaje del correo' });
    }

    let targets = destinatarios;
    if ((!targets || targets.length === 0) && supabase) {
      const { data: clients } = await supabase
        .from('clientes')
        .select('id, nombre, apellido, email')
        .eq('activo', true);
      targets = (clients || []).map(c => ({ email: c.email, nombre: `${c.nombre} ${c.apellido}`.trim() }));
    }

    // Filtrar emails válidos y no invitados
    targets = (targets || []).filter(t => {
      const clean = String(t.email || '').trim().toLowerCase();
      const esInvitado = clean.startsWith('invitado-') && clean.endsWith('@kaha.com');
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean) && !esInvitado;
    });

    if (targets.length === 0) {
      return res.status(400).json({ ok: false, error: 'No se encontraron destinatarios con email válido' });
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';
    const subject = asunto || '💚 ¡Comenzamos un nuevo mes en KAHA!';

    console.log(`>> [send-monthly-email] Iniciando envío de correos a ${targets.length} socios...`);

    if (!apiKey) {
      console.log(`>> [send-monthly-email] [DEV-SIMULACIÓN] Mensaje mensual simulado a ${targets.length} socios.`);
      return res.status(200).json({ ok: true, enviados: targets.length, errores: 0, total: targets.length, simulated: true });
    }

    const htmlBody = `<!doctype html><html><body style="margin:0;background:#062319;font-family:Inter,Arial,sans-serif;color:#f4f4f5;">
    <div style="max-width:540px;margin:0 auto;padding:24px;">
      <div style="background:#043d2f;border:1px solid #059669;border-radius:24px 24px 0 0;padding:32px 28px 24px;text-align:center;">
        <div style="display:inline-block;background:#10b981;color:#043d2f;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:12px;font-family:monospace;">KAHA GYM</div>
        <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:900;letter-spacing:-0.03em;">¡Nuevo Mes de Entrenamiento! 💚</h1>
      </div>
      <div style="background:#064e3b;border:1px solid #059669;border-top:none;border-radius:0 0 24px 24px;padding:28px;">
        <div style="color:#ecfdf5;font-size:14px;line-height:1.7;white-space:pre-line;">
${contenidoMensaje}
        </div>
        <div style="margin-top:28px;padding-top:20px;border-top:1px solid rgba(52,211,153,0.2);text-align:center;">
          <p style="margin:0;color:#6ee7b7;font-size:12px;">Equipo KAHA GYM — Entrená con nosotros</p>
        </div>
      </div>
    </div>
  </body></html>`;

    // Utilizar Resend Batch API para evitar rate-limits de 2 req/s
    const batchPayload = targets.map(t => ({
      from,
      to: [String(t.email).trim().toLowerCase()],
      subject,
      html: htmlBody
    }));

    let enviados = 0;
    let errores = 0;
    const chunkSize = 100;

    for (let i = 0; i < batchPayload.length; i += chunkSize) {
      const chunk = batchPayload.slice(i, i + chunkSize);
      try {
        const resp = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk)
        });

        if (resp.ok) {
          enviados += chunk.length;
        } else {
          const errData = await resp.json().catch(() => ({}));
          console.error('>> [send-monthly-email] Error de Resend Batch:', errData);
          errores += chunk.length;
        }
      } catch (chunkErr) {
        console.error('>> [send-monthly-email] Error de conexión Resend:', chunkErr);
        errores += chunk.length;
      }
    }

    console.log(`>> [send-monthly-email] Envío finalizado: ${enviados} enviados, ${errores} errores.`);
    return res.status(200).json({ ok: true, enviados, errores, total: targets.length });
  } catch (err) {
    console.error('>> [send-monthly-email] Error general:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Envía un email sobre una clase puntual a un alumno vía Resend
async function enviarEmailClase({ email, nombreSocio, asunto, mensaje, claseTxt }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const esInvitado = cleanEmail.startsWith('invitado-') && cleanEmail.endsWith('@kaha.com');
  const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail);
  if (!emailValido || esInvitado) return { ok: false, reason: 'sin_email_valido' };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log(`>> [send-class-email] [DEV-SIMULACIÓN] Email para ${cleanEmail} (${nombreSocio}): ${asunto}`);
    return { ok: true, id: `sim-${Date.now()}`, simulated: true };
  }

  const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';
  const subject = asunto || `Aviso sobre tu clase ${claseTxt || ''} — KAHA GYM`;

  const html = `<!doctype html><html><body style="margin:0;background:#062319;font-family:Inter,Arial,sans-serif;color:#f4f4f5;">
    <div style="max-width:540px;margin:0 auto;padding:24px;">
      <div style="background:#043d2f;border:1px solid #059669;border-radius:24px 24px 0 0;padding:28px 24px 22px;text-align:center;">
        <div style="display:inline-block;background:#10b981;color:#043d2f;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:10px;font-family:monospace;">KAHA GYM</div>
        <h1 style="color:#ffffff;margin:0;font-size:20px;font-weight:900;letter-spacing:-0.02em;">Aviso de Clase</h1>
        ${claseTxt ? `<div style="color:#a7f3d0;font-size:13px;font-weight:700;margin-top:6px;">${claseTxt}</div>` : ''}
      </div>
      <div style="background:#064e3b;border:1px solid #059669;border-top:none;border-radius:0 0 24px 24px;padding:26px;">
        <div style="color:#ecfdf5;font-size:14px;line-height:1.7;white-space:pre-line;">
${mensaje}
        </div>
        <div style="margin-top:28px;padding-top:20px;border-top:1px solid rgba(52,211,153,0.2);text-align:center;">
          <p style="margin:0;color:#6ee7b7;font-size:12px;">Equipo KAHA GYM — Entrená con nosotros</p>
        </div>
      </div>
    </div>
  </body></html>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [cleanEmail], subject, html })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error('>> [send-class-email] Error de Resend para', cleanEmail, data);
    return { ok: false, reason: 'resend_error', detail: data };
  }
  return { ok: true, id: data.id };
}

// Endpoint para enviar email a los alumnos de una clase puntual
app.post('/api/send-class-email', async (req, res) => {
  try {
    const { asunto, mensaje, claseTxt = '', profesor = '', destinatarios = [] } = req.body || {};

    if (!destinatarios || destinatarios.length === 0) {
      return res.status(400).json({ ok: false, error: 'No se enviaron destinatarios' });
    }

    console.log(`>> [send-class-email] Enviando aviso de clase "${claseTxt}" a ${destinatarios.length} alumnos...`);

    let enviados = 0;
    let errores = 0;
    const fallidos = [];

    for (const target of destinatarios) {
      if (!target.email) continue;

      const firstName = (target.nombre || 'Socio').trim().split(' ')[0] || 'Socio';
      const mensajePersonalizado = (mensaje || '')
        .replace(/{nombre}/g, firstName)
        .replace(/{clase}/g, claseTxt)
        .replace(/{profesor}/g, profesor || 'el profesor asignado');

      const asuntoPersonalizado = (asunto || `Aviso sobre tu clase ${claseTxt} — KAHA GYM`)
        .replace(/{nombre}/g, firstName)
        .replace(/{clase}/g, claseTxt)
        .replace(/{profesor}/g, profesor || 'el profesor asignado');

      const resMail = await enviarEmailClase({
        email: target.email,
        nombreSocio: target.nombre || 'Socio',
        asunto: asuntoPersonalizado,
        mensaje: mensajePersonalizado,
        claseTxt
      });

      if (resMail.ok) {
        enviados++;
      } else {
        errores++;
        fallidos.push({ email: target.email, motivo: resMail.reason });
      }
    }

    console.log(`>> [send-class-email] Envío completado: ${enviados} enviados, ${errores} errores.`);
    return res.status(200).json({
      ok: true,
      enviados,
      errores,
      total: destinatarios.length,
      fallidos
    });
  } catch (err) {
    console.error('>> [send-class-email] Error general:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Genera HTML para novedades de KAHA GYM
function generarHtmlEmailNovedad(novedad, nombreSocio) {
  const iconos = {
    ARANCELES: '💰',
    TURNOS: '📅',
    EVENTOS: '🎉',
    INFORMACION: '📢'
  };
  const icono = iconos[novedad?.categoria] || '📢';
  const tag = {
    ARANCELES: 'Aranceles y Pagos',
    TURNOS: 'Horarios y Turnos',
    EVENTOS: 'Talleres y Eventos',
    INFORMACION: 'Comunicado Oficial'
  }[novedad?.categoria] || 'Comunicado';

  const firstName = (nombreSocio || 'Socio').trim().split(' ')[0] || 'Socio';

  return `<!doctype html><html><body style="margin:0;background:#062319;font-family:Inter,Arial,sans-serif;color:#1f2937;">
    <div style="max-width:560px;margin:20px auto;padding:0 16px;">
      <div style="background:#043d2f;border:1px solid #059669;border-radius:24px 24px 0 0;padding:28px 24px 22px;text-align:center;">
        <div style="display:inline-block;background:#10b981;color:#043d2f;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:10px;">KAHA GYM</div>
        <div style="margin-bottom:6px;">
          <span style="display:inline-block;background:rgba(255,255,255,0.12);color:#a7f3d0;font-size:11px;font-weight:700;padding:3px 10px;border-radius:8px;text-transform:uppercase;">${icono} ${tag}</span>
          ${novedad?.destacado ? '<span style="display:inline-block;background:#f59e0b;color:#ffffff;font-size:10px;font-weight:900;padding:3px 8px;border-radius:8px;margin-left:6px;text-transform:uppercase;">⭐ Destacado</span>' : ''}
        </div>
        <h1 style="color:#ffffff;margin:8px 0 0;font-size:20px;font-weight:900;letter-spacing:-0.02em;">${novedad?.titulo || 'Comunicado'}</h1>
      </div>
      <div style="background:#ffffff;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 24px 24px;padding:26px;">
        <p style="margin:0 0 14px;color:#111827;font-size:14px;font-weight:600;">¡Hola, ${firstName}! 👋</p>
        <div style="color:#374151;font-size:14px;line-height:1.75;white-space:pre-line;background:#f9fafb;border:1px solid #f3f4f6;border-radius:16px;padding:18px;margin-bottom:20px;">
${novedad?.contenido || ''}
        </div>
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:12px;margin-bottom:18px;text-align:center;">
          <p style="margin:0;color:#166534;font-size:12px;font-weight:600;">📲 Podés ver todas las circulares y gestionar tus turnos desde tu portal de socio en KAHA GYM.</p>
        </div>
        <div style="border-top:1px solid #f3f4f6;padding-top:16px;text-align:center;">
          <p style="margin:0;color:#059669;font-size:12px;font-weight:700;">Equipo KAHA GYM</p>
          <p style="margin:3px 0 0;color:#9ca3af;font-size:11px;">Entrenamiento, salud y movimiento 💚</p>
        </div>
      </div>
    </div>
  </body></html>`;
}

// Endpoint para enviar novedades y comunicados por email a los socios
app.post('/api/send-novedad-email', async (req, res) => {
  try {
    const { novedad, destinatarios = [] } = req.body || {};

    if (!novedad || !novedad.titulo) {
      return res.status(400).json({ ok: false, error: 'Faltan datos de la novedad' });
    }

    let targets = destinatarios;
    if ((!targets || targets.length === 0) && supabase) {
      const query = supabase
        .from('clientes')
        .select('id, nombre, apellido, email')
        .eq('activo', true);

      if (novedad.socio_id) {
        query.eq('id', novedad.socio_id);
      }

      const { data: clients, error: cliErr } = await query;
      if (cliErr) throw cliErr;
      targets = (clients || []).map(c => ({
        id: c.id,
        nombre: `${c.nombre} ${c.apellido || ''}`.trim(),
        email: c.email
      }));
    }

    // Filtrar emails válidos y no invitados
    targets = (targets || []).filter(t => {
      const clean = String(t.email || '').trim().toLowerCase();
      const esInvitado = clean.startsWith('invitado-') && clean.endsWith('@kaha.com');
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean) && !esInvitado;
    });

    if (targets.length === 0) {
      return res.status(400).json({ ok: false, error: 'No se encontraron destinatarios con email válido' });
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';
    const iconos = { ARANCELES: '💰', TURNOS: '📅', EVENTOS: '🎉', INFORMACION: '📢' };
    const icono = iconos[novedad.categoria] || '📢';
    const prefijo = novedad.destacado ? '⭐ ' : '';
    const subject = novedad.asunto || `${prefijo}${icono} ${novedad.titulo} — KAHA GYM`;

    console.log(`>> [send-novedad-email] Enviando novedad "${novedad.titulo}" a ${targets.length} socios...`);

    let enviados = 0;
    let errores = 0;
    const fallidos = [];

    if (!apiKey) {
      console.log(`>> [send-novedad-email] [DEV-SIMULACIÓN] Novedad enviada simulada a ${targets.length} socios.`);
      return res.status(200).json({
        ok: true,
        enviados: targets.length,
        errores: 0,
        total: targets.length,
        simulated: true
      });
    }

    // Si hay muchos destinatarios, usar Resend Batch API (hasta 100 por lote)
    const batchPayload = targets.map(t => {
      const cleanEmail = String(t.email).trim().toLowerCase();
      const html = novedad.html || generarHtmlEmailNovedad(novedad, t.nombre);
      return {
        from,
        to: [cleanEmail],
        subject,
        html
      };
    });

    const chunkSize = 100;
    for (let i = 0; i < batchPayload.length; i += chunkSize) {
      const chunk = batchPayload.slice(i, i + chunkSize);
      try {
        const resp = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk)
        });

        if (resp.ok) {
          enviados += chunk.length;
        } else {
          const errData = await resp.json().catch(() => ({}));
          console.error('>> [send-novedad-email] Error de Resend Batch:', errData);
          errores += chunk.length;
          fallidos.push({ lote: i, error: errData });
        }
      } catch (chunkErr) {
        console.error('>> [send-novedad-email] Error de conexión Resend:', chunkErr);
        errores += chunk.length;
      }
    }

    // Registrar en logs_auditoria si Supabase está activo
    if (supabase) {
      await supabase.from('logs_auditoria').insert({
        accion: 'EMAIL_NOVEDAD_ENVIADO',
        detalles: {
          novedad_id: novedad.id,
          titulo: novedad.titulo,
          categoria: novedad.categoria,
          destinatarios_total: targets.length,
          enviados,
          errores,
          fecha: new Date().toISOString()
        }
      }).catch(err => console.warn('>> [send-novedad-email] Error al registrar log:', err.message));
    }

    console.log(`>> [send-novedad-email] Envío completado: ${enviados} enviados, ${errores} errores.`);
    return res.status(200).json({
      ok: true,
      enviados,
      errores,
      total: targets.length,
      fallidos
    });
  } catch (err) {
    console.error('>> [send-novedad-email] Error general:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});



// ============================================================================
// COBRANZA AUTOMÁTICA (día 5 y día 10)
//
// Calendario acordado con Juanchi:
//   día 1  -> la cuota del mes ya figura como deuda (lo hace la app, no un cron)
//   día 5  -> aviso al socio con la fecha límite
//   día 10 -> reporte a los administradores
//
// Los dispara pg_cron (ver migración 017). Los endpoints son idempotentes por
// día: el segundo llamado del mismo día no manda nada. Eso cubre el reintento
// del cron y también que alguien golpee la URL de prafuera.
// ============================================================================

const DIA_BAJA_RESERVA = 10;

// Fecha de hoy en Argentina (UTC-3 fijo, sin horario de verano desde 2009).
// new Date().toISOString() da el día equivocado entre las 21:00 y la medianoche.
function hoyArgentinaISO() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Devuelve true si este tipo de envío ya corrió hoy. El candado es la PK de
// envios_automaticos: si el insert choca, ya se mandó.
async function tomarCandadoDelDia(tipo) {
  if (!supabase) return { ok: false, motivo: 'sin_supabase' };
  const fecha = hoyArgentinaISO();
  const { error } = await supabase.from('envios_automaticos').insert({ tipo, fecha });
  if (error) {
    if (error.code === '23505') return { ok: false, motivo: 'ya_enviado_hoy', fecha };
    return { ok: false, motivo: 'error_candado', detalle: error.message };
  }
  return { ok: true, fecha };
}

async function registrarResultadoEnvio(tipo, fecha, enviados, errores, detalle) {
  if (!supabase) return;
  await supabase.from('envios_automaticos')
    .update({ enviados, errores, detalle })
    .eq('tipo', tipo).eq('fecha', fecha);
}

// Socios que están debiendo. Misma regla que src/lib/recordatorioDeuda.ts:
// deja afuera a los dados de baja, a los que están en reposo y a los exentos.
async function sociosQueDeben() {
  if (!supabase) return [];
  const { data: clientes, error } = await supabase
    .from('clientes')
    .select('id, nombre, apellido, email, telefono, deuda_acumulada, estado, ultimo_mes_pagado, exencion_cobro, reposo, activo')
    .eq('activo', true);
  if (error) {
    console.error('>> [cobranza] Error al leer clientes:', error.message);
    return [];
  }

  const hoy = hoyArgentinaISO();
  const mesActual = hoy.slice(0, 7);
  const diaDelMes = Number(hoy.slice(8, 10));

  return (clientes || []).filter(c => {
    if (c.reposo) return false; // cuenta congelada: no se le reclama
    const exento = c.exencion_cobro && c.exencion_cobro !== 'NINGUNA';
    const deuda = Number(c.deuda_acumulada || 0);
    if (exento && deuda <= 0) return false;
    if (deuda > 0 || c.estado === 'CON_DEUDA' || c.estado === 'MOROSO') return true;
    const pagoEsteMes = c.ultimo_mes_pagado && c.ultimo_mes_pagado >= mesActual;
    return diaDelMes >= 11 && !pagoEsteMes;
  });
}

async function enviarMailSimple({ email, asunto, titulo, cuerpo }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const esInvitado = cleanEmail.startsWith('invitado-') && cleanEmail.endsWith('@kaha.com');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail) || esInvitado) {
    return { ok: false, reason: 'sin_email_valido' };
  }
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, reason: 'sin_api_key' };
  const from = process.env.RESEND_FROM || 'KAHA GYM <onboarding@resend.dev>';

  const html = `<!doctype html><html><body style="margin:0;background:#062319;font-family:Inter,Arial,sans-serif;">
    <div style="max-width:540px;margin:0 auto;padding:24px;">
      <div style="background:#043d2f;border:1px solid #059669;border-radius:24px 24px 0 0;padding:28px;text-align:center;">
        <div style="display:inline-block;background:#10b981;color:#043d2f;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase;padding:4px 12px;border-radius:9999px;margin-bottom:12px;font-family:monospace;">KAHA GYM</div>
        <h1 style="color:#ffffff;margin:0;font-size:20px;font-weight:900;letter-spacing:-0.03em;">${titulo}</h1>
      </div>
      <div style="background:#064e3b;border:1px solid #059669;border-top:none;border-radius:0 0 24px 24px;padding:28px;">
        <div style="color:#ecfdf5;font-size:14px;line-height:1.7;white-space:pre-line;">${cuerpo}</div>
      </div>
    </div>
  </body></html>`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [cleanEmail], subject: asunto, html })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) return { ok: false, reason: 'resend_error', detail: data };
  return { ok: true, id: data.id };
}

// --- DÍA 5: DESHABILITADO POR SOLICITUD (Solo rige el proceso del día 10) ---
app.post('/api/cron/aviso-deuda', async (req, res) => {
  return res.status(200).json({
    ok: true,
    omitido: true,
    motivo: 'deshabilitado_por_solicitud_solo_dia_10'
  });
});

// --- DÍA 10: reporte a los administradores ---
app.post('/api/cron/reporte-morosos', async (req, res) => {
  try {
    const candado = await tomarCandadoDelDia('REPORTE_DIA_10');
    if (!candado.ok) {
      console.log(`>> [reporte-morosos] No se envía: ${candado.motivo}`, candado.detalle || "");
      // El detalle va en la respuesta a propósito: un cron que falla en silencio
      // es justamente lo que tuvo roto el reporte del día 10 durante meses.
      // Se informa el host (no la clave) para poder distinguir "cache viejo" de
      // "está apuntando a otro proyecto de Supabase" sin adivinar.
      return res.status(200).json({
        ok: true,
        omitido: true,
        motivo: candado.motivo,
        detalle: candado.detalle,
        supabase_host: supabaseHost
      });
    }

    const deudores = await sociosQueDeben();
    const admins = (process.env.ADMIN_EMAILS || 'totoarr17@gmail.com,jmferrariprofe@gmail.com')
      .split(',').map(s => s.trim()).filter(Boolean);

    const totalDeuda = deudores.reduce((acc, d) => acc + Number(d.deuda_acumulada || 0), 0);
    const filas = deudores
      .sort((a, b) => Number(b.deuda_acumulada || 0) - Number(a.deuda_acumulada || 0))
      .map(d => `• ${d.apellido}, ${d.nombre} — $${Number(d.deuda_acumulada || 0).toLocaleString('es-AR')} — ${d.telefono || 'sin tel'}`)
      .join('\n');

    const cuerpo = deudores.length === 0
      ? 'No hay socios con deuda este mes. 🎉'
      : `Hoy es ${candado.fecha}, día ${DIA_BAJA_RESERVA}: estos socios siguen sin pagar.\n\n` +
        `${filas}\n\n` +
        `Total adeudado: $${totalDeuda.toLocaleString('es-AR')}\n` +
        `Socios: ${deudores.length}\n\n` +
        `Entrá a la app para decidir a quién se le da de baja el turno y a quién se le perdona.`;

    let enviados = 0, errores = 0;
    for (const admin of admins) {
      const r = await enviarMailSimple({
        email: admin,
        asunto: `📋 Morosos al día ${DIA_BAJA_RESERVA} — ${deudores.length} socio(s)`,
        titulo: `Reporte de morosos`,
        cuerpo
      });
      if (r.ok) enviados++; else errores++;
    }

    await registrarResultadoEnvio('REPORTE_DIA_10', candado.fecha, enviados, errores, {
      morosos: deudores.length,
      total_deuda: totalDeuda
    });

    console.log(`>> [reporte-morosos] ${deudores.length} morosos, ${enviados} mails enviados.`);
    return res.status(200).json({ ok: true, morosos: deudores.length, enviados, errores });
  } catch (err) {
    console.error('>> [reporte-morosos] Error general:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Endpoint para envío del Reporte Ejecutivo de Cierre de Mes a Administradores (Días 1 a 5)
app.post('/api/send-admin-monthly-summary', async (req, res) => {
  try {
    const { asunto, cuerpo, destinatariosAdmin, titulo } = req.body || {};
    const defaultAdmins = (process.env.ADMIN_EMAILS || 'totoarr17@gmail.com,jmferrariprofe@gmail.com')
      .split(',').map(s => s.trim()).filter(Boolean);

    const admins = Array.isArray(destinatariosAdmin) && destinatariosAdmin.length > 0
      ? destinatariosAdmin
      : (typeof destinatariosAdmin === 'string' && destinatariosAdmin.trim() 
          ? destinatariosAdmin.split(',').map(s => s.trim()).filter(Boolean)
          : defaultAdmins);

    const subject = asunto || '📋 [KAHA GYM] Resumen Ejecutivo de Cierre de Mes';
    const title = titulo || 'Resumen Ejecutivo de Cierre de Mes';

    let enviados = 0, errores = 0;
    const detalles = [];

    for (const admin of admins) {
      const r = await enviarMailSimple({
        email: admin,
        asunto: subject,
        titulo: title,
        cuerpo: cuerpo || 'Reporte de administración KAHA GYM'
      });
      if (r.ok) {
        enviados++;
        detalles.push({ email: admin, ok: true, id: r.id });
      } else {
        errores++;
        detalles.push({ email: admin, ok: false, reason: r.reason });
      }
    }

    if (supabase) {
      await supabase.from('logs_auditoria').insert({
        accion: 'REPORTE_CIERRE_MES_ADMIN_ENVIADO',
        detalles: {
          destinatarios: admins,
          enviados,
          errores,
          asunto: subject,
          fecha: new Date().toISOString()
        }
      }).catch(err => console.warn('>> [send-admin-monthly-summary] Error al registrar log:', err.message));
    }

    console.log(`>> [send-admin-monthly-summary] Envío finalizado: ${enviados} enviados, ${errores} errores a ${admins.join(', ')}`);
    return res.status(200).json({ ok: true, enviados, errores, destinatarios: admins, detalles });
  } catch (err) {
    console.error('>> [send-admin-monthly-summary] Error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Serve static assets from build output folder
app.use(express.static(path.join(__dirname, 'dist')));

// SPA support: Route all remaining traffic to index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Server is running in production mode on port ${port}`);
  });
}

export default app;
