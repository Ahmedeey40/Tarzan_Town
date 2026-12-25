import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { PostForm } from "@/components/forms/community-forms";
import Avatar from "@/components/site/avatar";
import { Empty, PageHeader } from "@/components/site/ui";
import { getPage, getViewer, listMembers, listPosts } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("community");
  return { title: pick(page?.title, locale) || t("nav.community"), description: pick(page?.intro, locale) };
}

export default async function CommunityPage() {
  const { locale, t } = getT();
  const [page, posts, members, viewer] = await Promise.all([getPage("community"), listPosts(), listMembers(), getViewer()]);
  return (
    <>
      <PageHeader eyebrow={t("nav.community")} title={pick(page?.title, locale) || t("nav.community")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap grid gap-10 lg:grid-cols-[1fr_300px]">
          <div className="space-y-6">
            {viewer.user ? (
              <PostForm labels={{ title: t("community.title"), body: t("community.body"), post: t("community.post"), sending: t("common.sending") }} />
            ) : (
              <div className="card flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted">{t("community.loginToPost")}</p>
                <div className="flex gap-2"><Link href="/login?next=/community" className="btn-ghost btn-sm">{t("nav.login")}</Link><Link href="/register" className="btn-primary btn-sm">{t("nav.signup")}</Link></div>
              </div>
            )}
            {posts.length ? (
              <ul className="space-y-4">
                {posts.map((post) => (
                  <li key={post.id}>
                    <Link href={`/community/${post.id}`} className="card card-hover block p-6">
                      <h2 className="font-display text-lg font-semibold text-white">{post.title}</h2>
                      <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">{post.body}</p>
                      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted">
                        <span className="flex items-center gap-2"><Avatar name={post.author?.full_name || "?"} url={post.author?.avatar_url} size={24} /> {post.author?.full_name || "—"} · {formatDate(post.created_at, locale)}</span>
                        <span className="inline-flex items-center gap-1"><MessageSquare size={14} /> {post.comments?.[0]?.count ?? 0} {t("community.replies")}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty text={t("community.empty")} />
            )}
          </div>
          <aside className="space-y-6">
            {pick(page?.body, locale) && <p className="notice-info">{pick(page?.body, locale)}</p>}
            {members.length > 0 && (
              <div className="card p-6">
                <h2 className="mb-4 font-display text-base font-semibold text-white">{t("community.members")}</h2>
                <ul className="space-y-3">
                  {members.map((member) => (
                    <li key={member.id} className="flex items-center gap-3 text-sm text-slate-300"><Avatar name={member.full_name} url={member.avatar_url} size={32} /> {member.full_name}</li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </section>
    </>
  );
}
