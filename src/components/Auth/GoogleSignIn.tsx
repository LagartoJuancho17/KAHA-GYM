// src/components/Auth/GoogleSignIn.tsx
import React, { useState, useEffect } from 'react';
import { useGym } from '../../GymContext';
import { Mail, ArrowRight, AlertCircle, ShieldCheck, Lock, ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { LogoKahaNavidad } from '../Common/LogoKahaNavidad';

// Decodes Google's credential JWT securely on the client-side
function decodeJwt(token: string) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      window.atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (error) {
    console.error('Error decoding JWT:', error);
    return null;
  }
}

export const GoogleSignIn: React.FC = () => {
  const { signInWithGoogle, signInWithEmailAndPassword } = useGym();
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [btnLoaded, setBtnLoaded] = useState(false);

  // Custom email/password state
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "476950168779-qoejj8elncpaetpc8elreo5dmkgubedv.apps.googleusercontent.com";

  useEffect(() => {
    let interval: any;

    const renderGoogleButton = () => {
      const btnContainer = document.getElementById('google-real-btn-container');
      if (btnContainer && (window as any).google?.accounts?.id) {
        clearInterval(interval);
        
        if (!btnContainer.hasChildNodes()) {
          try {
            const google = (window as any).google;
            google.accounts.id.initialize({
              client_id: clientId,
              callback: (response: any) => {
                setLoading(true);
                const payload = decodeJwt(response.credential);
                if (payload) {
                  setTimeout(async () => {
                    await signInWithGoogle(payload.email, payload.name || payload.given_name, payload.picture);
                    // El servidor verifica firma, audiencia y rol. La decodificación
                    // local sólo sirve para la UI, nunca autoriza envíos pagados.
                    const receiptAuth = await fetch('/api/auth/google-receipts', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      credentials: 'same-origin',
                      body: JSON.stringify({ credential: response.credential })
                    }).catch(() => undefined);
                    if (receiptAuth?.ok) sessionStorage.setItem('kaha_receipt_auth', '1');
                    else sessionStorage.removeItem('kaha_receipt_auth');
                    setLoading(false);
                  }, 800);
                } else {
                  setErrorMsg('Error al decodificar la respuesta segura de Google.');
                  setLoading(false);
                }
              },
              auto_select: false,
            });

            btnContainer.innerHTML = '';
            google.accounts.id.renderButton(btnContainer, {
              theme: 'filled_blue',
              size: 'large',
              text: 'signin_with',
              shape: 'pill',
              width: '320',
              logo_alignment: 'left'
            });
            setBtnLoaded(true);
          } catch (error) {
            console.error("Failed to render Google login button:", error);
          }
        }
      }
    };

    interval = setInterval(renderGoogleButton, 800);
    renderGoogleButton();

    return () => {
      clearInterval(interval);
      const btnContainer = document.getElementById('google-real-btn-container');
      if (btnContainer) {
        btnContainer.innerHTML = '';
      }
    };
  }, [clientId]);

  const handleCustomEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!customEmail.trim() || !customEmail.includes('@')) {
      setErrorMsg('Ingresá un correo electrónico válido.');
      return;
    }

    if (!customPassword.trim()) {
      setErrorMsg('Por favor ingresá tu contraseña.');
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(customEmail, customPassword);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al iniciar sesión con las credenciales ingresadas.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8faf8] flex items-center justify-center p-4 pt-10 font-sans text-xs select-none relative overflow-hidden" id="google-signin-wrapper">
      
      {/* Classic Christmas red, white & green festive radial glows */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(21,128,61,0.12),transparent_55%),radial-gradient(circle_at_82%_18%,rgba(200,30,30,0.10),transparent_46%),radial-gradient(circle_at_20%_85%,rgba(200,30,30,0.07),transparent_48%),radial-gradient(circle_at_80%_85%,rgba(20,83,45,0.09),transparent_48%)] pointer-events-none"></div>

      {/* FESTIVE FROSTED CARD */}
      <div className="w-full max-w-md bg-white/95 backdrop-blur-sm border border-[#15803d]/25 rounded-3xl p-8 shadow-[0_20px_60px_-15px_rgba(20,83,45,0.16)] ring-1 ring-[#c81e1e]/15 relative z-10 space-y-6 animate-scale-in overflow-hidden">
        
        {/* Top festive ribbon accent */}
        <div className="absolute top-0 inset-x-0 h-1.5 xmas-ribbon-bar" aria-hidden="true" />

        {/* BRAND HEADER WITH SANTA HAT LOGO */}
        <div className="text-center space-y-3 pt-1">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#c81e1e] text-white text-[10.5px] font-semibold tracking-wide border border-[#991b1b]/30 shadow-xs">
            <span aria-hidden="true">🎄</span>
            <span>Felices Fiestas en KAHA</span>
          </div>

          <div className="flex flex-col justify-center items-center gap-3 pt-1">
            <div className="w-18 h-18 rounded-2xl bg-white border border-slate-200 shadow-md p-2.5 flex items-center justify-center ring-4 ring-[#15803d]/12">
              <LogoKahaNavidad
                className="w-12 h-12 rounded-xl"
                hatClassName="-top-4.5 -right-4 w-8 h-8"
                alt="KAHA GYM Logo"
              />
            </div>
            <div className="text-center space-y-0.5">
              <h1 className="font-display text-2xl font-black text-[#14532d] tracking-tight">
                KAHA GYM
              </h1>
              <p className="text-[#c81e1e] text-[10.5px] font-semibold tracking-wide">
                Gestión Integral · Edición Diciembre
              </p>
            </div>
          </div>

          <p className="text-slate-500 text-xs leading-relaxed max-w-xs mx-auto">
            Iniciá sesión para acceder a tu panel de socio, profesor o administrador.
          </p>
        </div>

        {/* LOADING STATE OR LOGIN OPTIONS */}
        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center space-y-3 bg-emerald-50/50 rounded-2xl border border-emerald-200/80 p-6">
            <div className="relative">
              <div className="w-11 h-11 rounded-full border-3 border-emerald-200 border-t-emerald-600 animate-spin"></div>
              <div className="absolute inset-0 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
              </div>
            </div>
            <div className="text-center space-y-0.5">
              <p className="text-zinc-900 font-bold text-xs">Verificando credenciales...</p>
              <p className="text-slate-500 text-[10px]">Iniciando sesión segura</p>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            
            {/* GOOGLE SIGN-IN SECTION WITH CHRISTMAS GREEN BACKGROUND */}
            <div className="bg-gradient-to-b from-[#f0fdf4] to-white border border-[#bbf7d0] rounded-2xl p-5 flex flex-col items-center justify-center space-y-3 shadow-xs">
              <span className="text-[10px] text-[#14532d] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-full border border-[#bbf7d0]">
                <Lock className="w-3 h-3 text-[#c81e1e]" /> Acceso Rápido con Google
              </span>

              {/* GRADIENT CHRISTMAS GREEN GOOGLE BUTTON CONTAINER */}
              <div className="relative w-full max-w-[320px] mx-auto group">
                {/* Visual Gradient Button */}
                <div className="w-full py-3.5 px-6 bg-gradient-to-r from-[#14532d] via-[#15803d] to-[#166534] group-hover:from-[#166534] group-hover:to-[#15803d] text-white font-extrabold rounded-full text-xs flex items-center justify-center gap-3 shadow-lg shadow-[#14532d]/25 transition-all duration-300 pointer-events-none border border-[#15803d]/40 tracking-wide uppercase">
                  <div className="w-6 h-6 bg-white rounded-full p-1 flex items-center justify-center shrink-0 shadow-xs">
                    <svg className="w-full h-full" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.62z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                    </svg>
                  </div>
                  <span>Acceder con Google</span>
                </div>

                {/* Real Google SDK Button Overlay (Transparent over gradient button) */}
                <div 
                  key="google-real-btn-container-key"
                  id="google-real-btn-container" 
                  className="absolute inset-0 opacity-0 cursor-pointer overflow-hidden flex items-center justify-center"
                ></div>
              </div>

              {!btnLoaded && (
                <div className="text-emerald-700 text-xs flex items-center gap-2 py-2 font-medium">
                  <div className="w-4 h-4 rounded-full border-2 border-emerald-300 border-t-emerald-600 animate-spin"></div>
                  <span>Cargando botón de Google...</span>
                </div>
              )}
            </div>

            {/* CUSTOM EMAIL BUTTON OR FORM */}
            {!showEmailForm ? (
              <button
                type="button"
                onClick={() => setShowEmailForm(true)}
                className="w-full py-3 px-4 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold rounded-2xl text-xs flex items-center justify-between border border-slate-200 transition-all cursor-pointer shadow-xs group"
              >
                <span className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                  <span>Ingresar con correo y contraseña</span>
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-1 transition-transform" />
              </button>
            ) : (
              <form onSubmit={handleCustomEmailSubmit} className="space-y-3 bg-slate-50/80 p-4 border border-slate-200 rounded-2xl animate-scale-in">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-emerald-600" /> Correo y Contraseña
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowEmailForm(false)}
                    className="text-[10px] text-slate-400 hover:text-slate-600 font-semibold flex items-center gap-0.5 cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" /> Volver
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Correo Electrónico</label>
                  <input
                    type="email"
                    required
                    autoFocus
                    placeholder="ejemplo@hotmail.com / yahoo.com"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-hidden text-zinc-900 transition-all"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Contraseña</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="Ingresá tu contraseña de acceso"
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-hidden text-zinc-900 transition-all pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer border-none bg-transparent"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <span className="text-[9.5px] text-slate-400 block italic">
                    (Para socios, tu contraseña por defecto es tu número de celular registrado)
                  </span>
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Ingresar con Contraseña</span>
                </button>
              </form>
            )}

            {/* ERROR & SUCCESS MESSAGES */}
            {errorMsg && (
              <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-[11px] font-semibold text-center flex items-center gap-2 justify-center">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-3 rounded-xl text-[11px] font-semibold text-center flex items-center gap-2 justify-center">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
