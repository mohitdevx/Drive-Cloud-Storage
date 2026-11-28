import { Suspense } from "react";
import { redirect } from "next/navigation";
import DashboardClient from "@/components/DashboardClient";
import { getSessionUser } from "@/lib/auth";
import { theme } from "@/lib/theme";

async function AuthenticatedDashboard() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  return <DashboardClient username={user} />;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className={`${theme.layout.page} flex items-center justify-center p-8`}>
          <div className={theme.text.muted}>Loading workspace...</div>
        </div>
      }
    >
      <AuthenticatedDashboard />
    </Suspense>
  );
}
