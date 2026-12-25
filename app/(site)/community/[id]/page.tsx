import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CommentForm, DeleteOwn } from "@/components/forms/community-forms";
import Avatar from "@/components/site/avatar";
import { getPost, getViewer, listComments } from "@/lib/data";
import { getT } from "@/lib/locale";
import { formatDate } from "@/lib/format";

type Props = { params: { id: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPost(params.id);
  return post ? { title: post.title, description: post.body.slice(0, 150) } : {};
}

export default async function PostPage({ params }: Props) {
  const { locale, t } = getT();
  const [post, viewer] = await Promise.all([getPost(params.id), getViewer()]);
  if (!post) notFound();
  const comments = await listComments(post.id);
  const isAdmin = viewer.profile?.role === "admin";
  return (
    <section className="section">
      <div className="wrap max-w-3xl">
        <Link href="/community" className="mb-8 inline-flex items-center gap-2 text-sm text-muted hover:text-white"><ArrowLeft size={16} className="rtl:-scale-x-100" /> {t("nav.community")}</Link>
        <article className="card p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-3 text-sm text-muted"><Avatar name={post.author?.full_name || "?"} url={post.author?.avatar_url} size={36} /> <span><span className="block font-medium text-white">{post.author?.full_name}</span>{formatDate(post.created_at, locale)}</span></div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{post.title}</h1>
          <p className="mt-4 whitespace-pre-line text-[15px] leading-8 text-slate-300">{post.body}</p>
          {(viewer.user?.id === post.author?.id || isAdmin) && (
            <div className="mt-6"><DeleteOwn kind="posts" id={post.id} label={t("common.delete")} confirm={t("community.deleteConfirm")} after="/community" /></div>
          )}
        </article>
        <h2 className="mb-4 mt-10 font-display text-lg font-semibold text-white">{comments.length} {t("community.replies")}</h2>
        <ul className="space-y-3">
          {comments.map((comment) => (
            <li key={comment.id} className="card p-5">
              <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted">
                <span className="flex items-center gap-2"><Avatar name={comment.author?.full_name || "?"} url={comment.author?.avatar_url} size={24} /> {comment.author?.full_name} · {formatDate(comment.created_at, locale)}</span>
                {(viewer.user?.id === comment.author?.id || isAdmin) && <DeleteOwn kind="comments" id={comment.id} label={t("common.delete")} confirm={t("community.deleteConfirm")} />}
              </div>
              <p className="whitespace-pre-line text-sm leading-7 text-slate-300">{comment.body}</p>
            </li>
          ))}
        </ul>
        <div className="mt-6">
          {viewer.user ? (
            <CommentForm postId={post.id} labels={{ placeholder: t("community.writeReply"), reply: t("community.reply"), sending: t("common.sending") }} />
          ) : (
            <p className="notice-info">{t("community.loginToPost")} <Link href={`/login?next=/community/${post.id}`} className="underline">{t("nav.login")}</Link></p>
          )}
        </div>
      </div>
    </section>
  );
}
