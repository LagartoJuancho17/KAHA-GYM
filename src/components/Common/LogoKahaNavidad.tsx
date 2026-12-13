// src/components/Common/LogoKahaNavidad.tsx
import React from 'react';
import logoKaha from '../../assets/logokaha.png';

interface LogoKahaNavidadProps {
  className?: string;
  hatClassName?: string;
  alt?: string;
}

/**
 * Logo oficial de KAHA GYM con un gorro navideño vectorial delicado
 * posado sobre la esquina superior derecha.
 * `className` controla el tamaño del contenedor (ej: "w-8 h-8", "w-12 h-12").
 */
export const LogoKahaNavidad: React.FC<LogoKahaNavidadProps> = ({
  className = 'w-8 h-8 rounded-xl',
  hatClassName = '-top-2.5 -right-2 w-6 h-6',
  alt = 'KAHA GYM'
}) => {
  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      <img
        src={logoKaha}
        alt={alt}
        className="w-full h-full object-contain rounded-[inherit]"
      />
      <svg
        viewBox="0 0 36 36"
        className={`absolute pointer-events-none drop-shadow-xs rotate-[14deg] z-10 ${hatClassName}`}
        aria-hidden="true"
      >
        {/* Gorro rojo carmesí con caída suave */}
        <path
          d="M7 22 C8 11, 17 5, 26 9 C29 10.5, 31 13.5, 30.5 16 C28.5 14, 24.5 13.5, 22.5 15 C21.5 17.5, 23 20.5, 24 22 Z"
          fill="#b81d2c"
        />
        {/* Sombra sutil del pliegue */}
        <path
          d="M17 8.5 C21 8.5, 25 10.5, 27.5 13.2 C25 13, 22.8 13.5, 21.5 15 C20.2 12.2, 18.8 10, 17 8.5 Z"
          fill="#8f1320"
          opacity="0.45"
        />
        {/* Borde blanco de piel/nieve */}
        <rect
          x="5.5"
          y="20.5"
          width="20.5"
          height="5.2"
          rx="2.6"
          fill="#ffffff"
          stroke="#e2ddd0"
          strokeWidth="0.9"
        />
        {/* Pompón */}
        <circle
          cx="31"
          cy="16.5"
          r="3.2"
          fill="#ffffff"
          stroke="#e2ddd0"
          strokeWidth="0.9"
        />
        {/* Destello dorado discreto */}
        <circle cx="15" cy="14" r="1.2" fill="#f3c65f" opacity="0.9" />
      </svg>
    </span>
  );
};
