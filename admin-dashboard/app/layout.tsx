import "./globals.css";
import { GlobalSearch } from "@/components/intelligence/GlobalSearch";
import { ModerationTasksProvider } from "@/components/moderation/ModerationTasksProvider";
import { ModerationBell } from "@/components/moderation/ModerationBell";
import AdminGuard from "@/components/AdminGuard";
import { IntelligenceSidebar } from "@/components/intelligence/Sidebar";
export const metadata = { title: "Backyrd Intelligence", description: "Founder Intelligence Dashboard for Backyrd" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body><AdminGuard><ModerationTasksProvider><div className="bi-shell"><IntelligenceSidebar /><main className="bi-main"><div className="admin-globalToolbar"><GlobalSearch /><div className="admin-desktopBell"><ModerationBell /></div></div>{children}</main></div></ModerationTasksProvider></AdminGuard></body></html>;
}
