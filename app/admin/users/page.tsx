import RoleButton from "@/components/admin/role-button";
import Avatar from "@/components/site/avatar";
import { adminDb } from "@/lib/admin/guard";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

type Account = { id: string; email: string; full_name: string; avatar_url: string | null; role: "user" | "admin"; created_at: string; last_sign_in_at: string | null; confirmed: boolean };

export default async function Users() {
  const { locale, t } = getT();
  const admin = await adminDb();
  if (!admin) return null;
  const { data, error } = await admin.db.rpc("admin_users");
  const people = (data ?? []) as Account[];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">{t("admin.users")} <span className="text-lg text-muted">({people.length})</span></h1>
        <p className="mt-2 text-sm text-muted">{t("admin.confirmFirst")}</p>
      </div>
      {error && <p className="notice-error">{t("common.error")}</p>}
      <ul className="space-y-3">
        {people.map((person) => {
          const me = person.id === admin.user.id;
          return (
            <li key={person.id} className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <Avatar name={person.full_name || person.email} url={person.avatar_url} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-white">{person.full_name || "—"} {me && <span className="chip ms-2">{t("admin.you")}</span>} {person.role === "admin" && <span className="chip ms-1 border-primary-500/40 text-primary-300">admin</span>}</p>
                <p className="truncate text-sm text-slate-400">{person.email}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
                  <span>{t("admin.joined")}: {formatDate(person.created_at, locale)}</span>
                  <span>{t("admin.lastSignIn")}: {person.last_sign_in_at ? formatDate(person.last_sign_in_at, locale) : "—"}</span>
                  {!person.confirmed && <span className="text-amber-300">{t("admin.unconfirmed")}</span>}
                </p>
              </div>
              {!me && (person.role === "admin"
                ? <RoleButton id={person.id} role="user" label={t("admin.makeUser")} confirm={`${t("admin.makeUser")}: ${person.email}?`} />
                : <RoleButton id={person.id} role="admin" label={t("admin.makeAdmin")} confirm={`${t("admin.makeAdmin")}: ${person.email}?`} />)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
