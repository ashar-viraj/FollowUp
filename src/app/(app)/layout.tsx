import { TopBar } from "@/components/layout/TopBar";
import { requirePageUser } from "@/lib/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageUser();
  return (
    <div className="flex min-h-svh flex-col">
      <TopBar user={user} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
