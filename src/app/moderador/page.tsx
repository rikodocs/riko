"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getViewerSession, clearViewerSession, homeForRole, type ViewerSession } from "@/lib/viewer-session";
import ModeradorWorkspace from "@/components/moderador/ModeradorWorkspace";

export default function ModeradorPage() {
  const router = useRouter();
  const [session, setSession] = useState<ViewerSession | null>(null);

  useEffect(() => {
    const s = getViewerSession();
    if (!s) {
      router.push("/");
      return;
    }
    if (s.role !== "moderador") {
      router.push(homeForRole(s.role));
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(s);
  }, [router]);

  if (!session) return null;

  return (
    <ModeradorWorkspace
      viewer={session}
      onLogout={() => {
        clearViewerSession();
        router.push("/");
      }}
    />
  );
}
