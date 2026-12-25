import type { Metadata } from "next";
import { Empty, PageHeader, ProductCard } from "@/components/site/ui";
import { getPage, listProducts } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("products");
  return { title: pick(page?.title, locale) || t("nav.products"), description: pick(page?.intro, locale) };
}

export default async function ProductsPage() {
  const { locale, t } = getT();
  const [page, products] = await Promise.all([getPage("products"), listProducts()]);
  return (
    <>
      <PageHeader eyebrow={t("nav.products")} title={pick(page?.title, locale) || t("nav.products")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap">
          {products.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{products.map((product) => <ProductCard key={product.id} product={product} locale={locale} t={t} />)}</div>
          ) : (
            <Empty text={t("common.empty")} />
          )}
        </div>
      </section>
    </>
  );
}
