import { redirect } from "next/navigation";

export default function OldSignalsPage() {
  redirect("/admin/machines/trend/signals");
}
