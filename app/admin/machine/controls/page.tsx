import { redirect } from "next/navigation";

/** Strategy parameters are no longer edited by hand: each machine has simple ON / OFF controls. */
export default function OldControlsPage() {
  redirect("/admin/machines/trend");
}
