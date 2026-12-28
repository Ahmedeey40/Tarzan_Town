import { redirect } from "next/navigation";

/** Results of earlier jobs stay readable at /admin/machine/backtests/[id]. */
export default function OldBacktestsPage() {
  redirect("/admin/machines/trend/backtests");
}
