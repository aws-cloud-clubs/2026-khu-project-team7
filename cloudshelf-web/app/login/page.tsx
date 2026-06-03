"use client";

import { type FormEvent, useState } from "react";
import { Lock, LogIn } from "lucide-react";

export default function LoginPage() {
  const [email, setEmail] = useState("your-email@example.com");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [password, setPassword] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/session/login", {
        body: JSON.stringify({ email, password }),
        headers: {
          "Content-Type": "application/json"
        },
        method: "POST"
      });

      if (!response.ok) {
        setError(response.status === 500 ? "로그인 설정이 아직 없어요." : "이메일이나 비밀번호를 확인해 주세요.");
        return;
      }

      const next = new URLSearchParams(window.location.search).get("next") || "/";
      window.location.assign(next);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-mark">
          <Lock size={20} aria-hidden="true" />
        </div>
        <p>CloudShelf</p>
        <h1 id="login-title">로그인</h1>

        <form className="login-form" onSubmit={handleSubmit}>
          <label>
            이메일
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              value={email}
            />
          </label>
          <label>
            비밀번호
            <input
              autoComplete="current-password"
              autoFocus
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              value={password}
            />
          </label>

          {error && <span className="login-error">{error}</span>}

          <button disabled={isSubmitting || !email.trim() || !password} type="submit">
            <LogIn size={16} aria-hidden="true" />
            {isSubmitting ? "확인 중" : "들어가기"}
          </button>
        </form>
      </section>
    </main>
  );
}
