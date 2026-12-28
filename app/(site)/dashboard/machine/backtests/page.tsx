import { redirect } from "next/navigation";

// Members no longer run backtests (admin only): each machine's results are on its product page and in the dashboard.
export default function MemberBacktests() {
  redirect("/dashboard/machine");
}
