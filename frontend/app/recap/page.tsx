"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WorldCupLoader } from "@/components/WorldCupLoader";
import { supabase } from "@/lib/supabase/client";
import { RecapStory, type RecapData } from "./RecapStory";
import styles from "./recap.module.css";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

export default function RecapPage() {
  const router = useRouter();
  const [data, setData] = useState<RecapData | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (controller.signal.aborted) return;
        if (!session) {
          router.replace("/login");
          return;
        }
        const response = await fetch(`${API_BASE_URL}/recap/me`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (response.status === 404) {
          router.replace("/onboarding");
          return;
        }
        if (!response.ok)
          throw new Error("Your recap couldn't load. Give it another go.");
        const recap: RecapData = await response.json();
        if (!controller.signal.aborted) setData(recap);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error ? err.message : "Your recap couldn't load.",
          );
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [router, attempt]);

  if (data) return <RecapStory data={data} />;

  return (
    <main className={styles.loading}>
      {error ? (
        <div className={styles.error}>
          <p className={styles.kicker}>Road to 26 / Recap</p>
          <h1>Technical timeout.</h1>
          <p>{error}</p>
          <button
            onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
          <Link href="/">Back home</Link>
        </div>
      ) : (
        <WorldCupLoader />
      )}
    </main>
  );
}
