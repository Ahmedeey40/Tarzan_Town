import Link from "next/link";
import { DeleteOwn } from "@/components/forms/community-forms";
import { Empty } from "@/components/site/ui";
import { getViewer } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";
import { ownRows } from "@/lib/own";

export default async function MyPosts() {
  const { locale, t } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const posts = await ownRows<{ id: string; title: string; status: string; created_at: string }>("posts", user.id, "id, title, status, created_at");
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Link href="/community" className="btn-primary">{t("community.newPost")}</Link></div>
      {posts.length ? (
        <ul className="space-y-3">
          {posts.map((post) => (
            <li key={post.id} className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Link href={`/community/${post.id}`} className="font-semibold text-white hover:text-primary-300">{post.title}</Link>
                <p className="text-xs text-muted">{formatDate(post.created_at, locale)} · {t(post.status === "published" ? "common.published" : "common.hidden")}</p>
              </div>
              <DeleteOwn kind="posts" id={post.id} label={t("common.delete")} confirm={t("community.deleteConfirm")} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty text={t("community.empty")} />
      )}
    </div>
  );
}
