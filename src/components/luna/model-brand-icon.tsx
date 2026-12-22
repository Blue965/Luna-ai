/**
 * Icônes de marque des modèles IA de la palette Luna.
 * Logos vectoriels inline (aucune requête externe) avec les couleurs
 * reconnaissables de chaque créateur : OpenAI, Google Gemini, Anthropic
 * Claude, DeepSeek, Qwen, xAI, Meta, Mistral, Z.ai, Cohere et Groq.
 */
import { useId } from "react";
import { cn } from "@/lib/utils";
import type { ModelBrand } from "@/lib/types";

const BRAND_TILES: Record<ModelBrand, string> = {
  openai: "bg-zinc-950 ring-1 ring-white/15",
  google: "bg-[#0b1020] ring-1 ring-white/10",
  anthropic: "bg-[#d97757] ring-1 ring-[#f0a98d]/40",
  deepseek:
    "bg-gradient-to-br from-[#4d6bfe] to-[#1f3bd8] ring-1 ring-blue-300/30",
  qwen: "bg-gradient-to-br from-[#31156b] via-[#4f2cc4] to-[#2c1a8f] ring-1 ring-violet-300/30",
  zhipu:
    "bg-gradient-to-br from-[#0b4f6c] to-[#0e7490] ring-1 ring-cyan-300/30",
  xai: "bg-black ring-1 ring-white/20",
  meta: "bg-gradient-to-br from-[#0b2a4a] to-[#0f4c81] ring-1 ring-sky-300/30",
  mistral: "bg-[#14110c] ring-1 ring-amber-300/30",
  cohere: "bg-[#0b1f1a] ring-1 ring-emerald-300/25",
  groq: "bg-[#1b0d07] ring-1 ring-orange-400/30",
  other:
    "bg-gradient-to-br from-[#1f2937] to-[#111827] ring-1 ring-violet-300/25",
};

const OPENAI_PATH =
  "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-2.9999l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z";

function BrandGlyph({ brand, size }: { brand: ModelBrand; size: number }) {
  const gradientId = useId().replace(/:/g, "");
  const style = { width: size, height: size };
  const svgProps = {
    viewBox: "0 0 24 24",
    style,
    "aria-hidden": true as const,
  };

  switch (brand) {
    case "openai":
      return (
        <svg {...svgProps} fill="currentColor" className="text-white">
          <path d={OPENAI_PATH} />
        </svg>
      );
    case "google":
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient
              id={`${gradientId}-gemini`}
              x1="3"
              y1="3"
              x2="21"
              y2="21"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0" stopColor="#4E8DF5" />
              <stop offset="0.5" stopColor="#9B72CB" />
              <stop offset="1" stopColor="#D96570" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradientId}-gemini)`}
            d="M12 2.2c.75 5.09 4.71 9.05 9.8 9.8-5.09.75-9.05 4.71-9.8 9.8-.75-5.09-4.71-9.05-9.8-9.8 5.09-.75 9.05-4.71 9.8-9.8Z"
          />
        </svg>
      );
    case "anthropic":
      return (
        <svg
          {...svgProps}
          fill="none"
          stroke="#FFF7F1"
          strokeWidth="2.1"
          strokeLinecap="round"
        >
          <path d="M12 2.8v18.4M3.8 7.4l16.4 9.2M20.2 7.4 3.8 16.6M5.7 4.8l12.6 14.4M18.3 4.8 5.7 19.2" />
        </svg>
      );
    case "deepseek":
      return (
        <svg {...svgProps}>
          <path
            fill="#EAF1FF"
            d="M2.8 13.4c1.4-4.2 5.7-6.9 10.2-6 2.2.4 4.1 1.6 5.4 3.4l2.5-2.4c.5-.5 1.4-.1 1.2.6l-1 3.2c.8 1.1 1.1 2.4.8 3.8-.6 3-3.7 5-7.6 5-4.4 0-8-2.2-10.5-6.5-.4-.4-.5-.8-1-1.1Z"
          />
          <circle cx="8.3" cy="11.5" r="1" fill="#2C4AE8" />
          <path
            d="M5.6 15.4c1.7 1.5 4 2.4 6.6 2.4"
            fill="none"
            stroke="#BFD0FF"
            strokeWidth="1"
            strokeLinecap="round"
            opacity=".8"
          />
        </svg>
      );
    case "qwen":
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient
              id={`${gradientId}-qwen`}
              x1="4"
              y1="4"
              x2="20"
              y2="20"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0" stopColor="#C4B5FD" />
              <stop offset="0.55" stopColor="#8B5CF6" />
              <stop offset="1" stopColor="#22D3EE" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradientId}-qwen)`}
            d="M12 2.6c1.35 4.7 2.9 6.25 7.6 7.6-4.7 1.35-6.25 2.9-7.6 7.6-1.35-4.7-2.9-6.25-7.6-7.6 4.7-1.35 6.25-2.9 7.6-7.6Z"
          />
          <circle cx="18.8" cy="5.2" r="1.8" fill="#67E8F9" />
        </svg>
      );
    case "zhipu":
      return (
        <svg
          {...svgProps}
          fill="none"
          stroke="#D7F8FF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 6h12L7 18h11" />
        </svg>
      );
    case "xai":
      return (
        <svg {...svgProps} fill="none" strokeLinecap="round">
          <path
            d="M5 4.5 19 19.5M19 4.5 5 19.5"
            stroke="#fff"
            strokeWidth="1.9"
          />
          <path
            d="M12 4.5h5.5L7 19.5H3.5"
            stroke="#fff"
            strokeWidth=".9"
            opacity=".55"
          />
        </svg>
      );
    case "meta":
      return (
        <svg
          {...svgProps}
          fill="none"
          stroke="#7DD3FC"
          strokeWidth="2.1"
          strokeLinecap="round"
        >
          <path d="M3.5 12c0-2.8 1.6-4.7 3.9-4.7 3 0 4.7 3.4 7.1 5.4 1.2 1 2.3 1.5 3.5 1.5 1.7 0 2.7-1.2 2.7-2.9 0-2.3-1.4-4.1-3.7-4.1-2.6 0-4.5 2.2-6 4.3" />
          <path d="M3.5 12c0 2.1 1.1 3.8 3 4.2 2.1.4 3.6-.8 5.2-2.8" />
        </svg>
      );
    case "mistral":
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient
              id={`${gradientId}-mistral`}
              x1="4"
              y1="6"
              x2="20"
              y2="18"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0" stopColor="#FFD800" />
              <stop offset="1" stopColor="#FF7A00" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradientId}-mistral)`}
            d="M4 18V6h3l2.5 3L12 6l2.5 3L17 6h3v12h-3v-6l-2.5 3L12 12l-2.5 3L7 12v6H4Z"
          />
          <rect x="4" y="16" width="3" height="2" fill="#FFD800" />
          <rect x="10.5" y="16" width="3" height="2" fill="#FF9D00" />
          <rect x="17" y="16" width="3" height="2" fill="#FFD800" />
        </svg>
      );
    case "cohere":
      return (
        <svg {...svgProps}>
          <circle cx="12" cy="4.8" r="2.2" fill="#FF7759" />
          <circle cx="18.2" cy="8.3" r="2.2" fill="#F6B85A" />
          <circle cx="18.2" cy="15.7" r="2.2" fill="#58D6B0" />
          <circle cx="12" cy="19.2" r="2.2" fill="#5B8DEF" />
          <circle cx="5.8" cy="15.7" r="2.2" fill="#9B7BF7" />
          <circle cx="5.8" cy="8.3" r="2.2" fill="#FF9AB5" />
          <circle cx="12" cy="12" r="2" fill="#fff" fillOpacity=".9" />
        </svg>
      );
    case "groq":
      return (
        <svg {...svgProps}>
          <path fill="#FF5A1F" d="M13.5 2 4 14h6l-1.5 8L19 9h-6.5l1-7Z" />
        </svg>
      );
    case "other":
      return (
        <svg {...svgProps}>
          <path
            fill="#C4B5FD"
            d="M12 3.2c.8 4.2 3.4 6.8 7.6 7.6-4.2.8-6.8 3.4-7.6 7.6-.8-4.2-3.4-6.8-7.6-7.6 4.2-.8 6.8-3.4 7.6-7.6Z"
          />
          <circle cx="18.6" cy="5.4" r="1.7" fill="#67E8F9" />
          <circle cx="5.6" cy="18.4" r="1.3" fill="#A78BFA" />
        </svg>
      );
  }
}

export interface ModelBrandIconProps {
  brand: ModelBrand;
  size?: number;
  className?: string;
}

/** Tuile arrondie contenant le logo du créateur du modèle. */
export function ModelBrandIcon({
  brand,
  size = 34,
  className,
}: ModelBrandIconProps) {
  const iconSize = Math.max(10, Math.round(size * 0.62));
  return (
    <span
      data-brand={brand}
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px]",
        BRAND_TILES[brand],
        className,
      )}
    >
      <BrandGlyph brand={brand} size={iconSize} />
    </span>
  );
}
