import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-6 text-center text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <h1 className="text-4xl font-bold tracking-tight">Twiggy Genie</h1>
      <p className="mt-4 text-lg text-zinc-600 dark:text-zinc-400">
        Order food from any AI assistant, over MCP.
      </p>
      <Link
        href="/genie"
        className="mt-8 rounded-full bg-zinc-900 px-6 py-3 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
      >
        Chat with Genie
      </Link>
      <div className="mt-6 flex items-center gap-6 text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/login" className="underline">
          Login
        </Link>
        <Link href="/signup" className="underline">
          Sign up
        </Link>
        <Link href="/profile" className="underline">
          Profile
        </Link>
      </div>
    </main>
  );
}
