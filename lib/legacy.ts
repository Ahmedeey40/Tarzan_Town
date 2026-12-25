/**
 * Old addresses of the static site, matched exactly (with their capital letters),
 * so the new lower-case pages do not redirect to themselves.
 */
export const LEGACY: Record<string, string> = {
  "/index": "/", "/index.html": "/",
  "/About": "/about", "/About.html": "/about",
  "/Contact": "/contact", "/Contact.html": "/contact",
  "/Services": "/services", "/Services.html": "/services",
  "/take": "/takes", "/take.html": "/takes",
  "/my_libary": "/library", "/my_libary.html": "/library",
  "/How_Works": "/how-it-works", "/How_Works.html": "/how-it-works",
  "/Help Center": "/help", "/Help Center.html": "/help",
  "/Community": "/community", "/Community.html": "/community",
  "/learn.html": "/learn",
  "/terms.html": "/terms",
  "/Privacy-Policy": "/privacy", "/Privacy-Policy.html": "/privacy",
  "/login.html": "/login",
  "/logout": "/auth/logout", "/logout.html": "/auth/logout",
  "/dashboard.html": "/dashboard", "/user_dashboard": "/dashboard", "/user_dashboard.html": "/dashboard",
  "/profile_edit": "/dashboard/profile", "/profile_edit.html": "/dashboard/profile",
  "/design": "/#designs", "/design.html": "/#designs",
};
