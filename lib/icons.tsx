import {
  Code2, Cpu, Globe, Layers, LineChart, Mail, MessageCircle, PenTool, Plug, Send, Server, ShoppingCart, Smartphone, Sparkles, Zap,
  Facebook, Music2, Twitter, Instagram, Youtube, Linkedin, Github, Phone, Star, type LucideIcon,
} from "lucide-react";

/** Icon names the admin can choose for services and highlights. */
export const ICONS: Record<string, LucideIcon> = {
  code: Code2, cpu: Cpu, globe: Globe, layers: Layers, "line-chart": LineChart, "pen-tool": PenTool, plug: Plug,
  server: Server, "shopping-cart": ShoppingCart, smartphone: Smartphone, sparkles: Sparkles, zap: Zap, star: Star,
};
export { ICON_NAMES } from "./icon-names";

export function Icon({ name, size = 20, className }: { name?: string | null; size?: number; className?: string }) {
  const Component = (name && ICONS[name]) || Sparkles;
  return <Component size={size} className={className} aria-hidden="true" />;
}

/** An icon for a social link, from its label or address. */
export function SocialIcon({ label, url, size = 18 }: { label: string; url: string; size?: number }) {
  const key = `${label} ${url}`.toLowerCase();
  const Component = key.includes("facebook") ? Facebook
    : key.includes("tiktok") ? Music2
    : key.includes("t.me") || key.includes("telegram") ? Send
    : key.includes("instagram") ? Instagram
    : key.includes("youtube") ? Youtube
    : key.includes("linkedin") ? Linkedin
    : key.includes("github") ? Github
    : key.includes("wa.me") || key.includes("whatsapp") ? MessageCircle
    : key.includes("mailto") ? Mail
    : key.includes("tel:") ? Phone
    : key.includes("x.com") || key.includes("twitter") ? Twitter
    : Globe;
  return <Component size={size} aria-hidden="true" />;
}
