"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";

const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];

const DIETS = ["veg", "jain", "eggetarian", "nonveg"];

interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  city: string;
  address: string | null;
  diet: string;
  allergens: string[];
  default_budget: number | null;
  is_eval_user: boolean;
}

export default function ProfilePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);

  const [name, setName] = useState("");
  const [city, setCity] = useState("Delhi");
  const [diet, setDiet] = useState("nonveg");
  const [allergensText, setAllergensText] = useState("");
  const [address, setAddress] = useState("");
  const [budgetText, setBudgetText] = useState("");

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function syncForm(u: UserProfile) {
    setUser(u);
    setName(u.name ?? "");
    setCity(u.city);
    setDiet(u.diet);
    setAllergensText(u.allergens.join(", "));
    setAddress(u.address ?? "");
    setBudgetText(u.default_budget !== null ? String(u.default_budget) : "");
  }

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const res = await fetch("/api/auth/me");
        if (res.status === 401) {
          if (active) setUnauthorized(true);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (active) setError(data?.error?.message ?? "Failed to load profile.");
          return;
        }
        if (active && data.user) {
          syncForm(data.user as UserProfile);
        }
      } catch {
        if (active) setError("Network error while loading profile.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);

    const allergens = allergensText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const budget = budgetText.trim() ? Number(budgetText.trim()) : null;

    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || null,
          city,
          diet,
          allergens,
          address: address.trim() || null,
          default_budget: budget,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not update profile.");
        return;
      }
      syncForm(data.user as UserProfile);
      setMessage("Profile saved.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading profile...</p>
      </main>
    );
  }

  if (unauthorized) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Not logged in</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Please log in or create an account to view and edit your profile.
        </p>
        <div className="flex gap-4 text-sm">
          <Link href="/login" className="underline">
            Log in
          </Link>
          <Link href="/signup" className="underline">
            Sign up
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Your Profile</h1>
      {user && (
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Signed in as {user.email}
          {user.is_eval_user ? " (eval user)" : ""}
        </p>
      )}
      <Link
        href="/genie"
        className="mt-4 rounded bg-zinc-900 px-4 py-2 text-center text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
      >
        Chat with Genie
      </Link>

      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span>Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span>City</span>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span>Diet</span>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          >
            {DIETS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span>Allergens (comma-separated)</span>
          <input
            type="text"
            placeholder="peanut, dairy"
            value={allergensText}
            onChange={(e) => setAllergensText(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span>Address</span>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span>Default budget (₹, optional)</span>
          <input
            type="number"
            min={1}
            max={100000}
            value={budgetText}
            onChange={(e) => setBudgetText(e.target.value)}
            className="rounded border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          />
        </label>

        {error && (
          <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            {error}
          </p>
        )}

        {message && (
          <p className="rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {saving ? "Saving..." : "Save profile"}
        </button>
      </form>
      <Link href="/genie" className="mt-4 text-center text-sm underline">
        Saved? Start ordering with Genie
      </Link>
    </main>
  );
}
