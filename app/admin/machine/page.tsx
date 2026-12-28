import { redirect } from "next/navigation";

/** The machines now have their own admin sections. */
export default function OldMachinePage() {
  redirect("/admin/machines");
}
