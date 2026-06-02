import {
  Archive,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  FolderUp,
  Library,
  MessageSquareText,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Tags,
  UploadCloud
} from "lucide-react";

const collections = [
  { name: "클라우드컴퓨팅", count: 18, active: true },
  { name: "데이터베이스", count: 12, active: false },
  { name: "운영체제", count: 9, active: false },
  { name: "AI Agent 세미나", count: 7, active: false }
];

const documents = [
  {
    title: "Lambda와 RDS 연결 패턴.pdf",
    meta: "클라우드컴퓨팅 · p.18-24",
    status: "DONE",
    tone: "emerald"
  },
  {
    title: "Spring HikariCP 실습 메모.md",
    meta: "데이터베이스 · 14 chunks",
    status: "DONE",
    tone: "blue"
  },
  {
    title: "서버리스 AI Agent 강의자료.pdf",
    meta: "AI Agent 세미나 · 처리 중",
    status: "INDEXING",
    tone: "amber"
  }
];

const results = [
  {
    title: "클라우드컴퓨팅 7주차.pdf",
    page: "p.18",
    score: "0.91",
    body: "Lambda 동시 실행이 증가하면 DB connection이 급격히 늘 수 있으며, RDS Proxy는 연결 풀을 안정화하는 중간 계층으로 동작한다."
  },
  {
    title: "Spring 실습 메모.md",
    page: "HikariCP",
    score: "0.87",
    body: "connectionTimeout, maximumPoolSize 설정은 요청 폭증 시 DB 보호와 응답 안정성에 직접 영향을 준다."
  },
  {
    title: "ICAC 인프라 설계.md",
    page: "API 계층",
    score: "0.82",
    body: "API Gateway와 Lambda 사이의 요청은 빠르게 반환하고, 무거운 작업은 큐 기반 worker로 분리한다."
  }
];

const notes = [
  "RDS Proxy는 DB 연결 수를 줄이는 장치라기보다 연결 폭증을 흡수하는 안정화 계층.",
  "성능 테스트에서는 Bedrock 호출을 직접 때리지 말고 jobId 반환 API를 측정.",
  "내 자료 안에서만 답변한다는 점을 발표에서 NotebookLM과 구분하기."
];

const navItems = [
  { icon: Library, label: "도서관", active: true },
  { icon: Search, label: "검색", active: false },
  { icon: NotebookPen, label: "메모", active: false },
  { icon: Archive, label: "아카이브", active: false }
];

export default function Home() {
  return (
    <main className="app-shell">
      <aside className="sidebar glass-panel">
        <div className="brand-row">
          <div className="brand-mark">
            <BookOpen size={22} aria-hidden="true" />
          </div>
          <div>
            <p className="eyebrow">CloudShelf</p>
            <h1>학습 아카이브</h1>
          </div>
        </div>

        <nav className="nav-list" aria-label="CloudShelf views">
          {navItems.map((item) => (
            <button className={item.active ? "nav-item active" : "nav-item"} key={item.label} title={item.label}>
              <item.icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <section className="collection-block" aria-labelledby="collection-heading">
          <div className="section-heading">
            <span id="collection-heading">학기 자료</span>
            <button className="icon-button" title="컬렉션 추가">
              <Plus size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="collection-list">
            {collections.map((collection) => (
              <button className={collection.active ? "collection active" : "collection"} key={collection.name}>
                <span>{collection.name}</span>
                <strong>{collection.count}</strong>
              </button>
            ))}
          </div>
        </section>

        <div className="quota-card">
          <div>
            <p>이번 달 사용량</p>
            <strong>18%</strong>
          </div>
          <div className="quota-track">
            <span />
          </div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar glass-panel">
          <div className="search-box">
            <Search size={19} aria-hidden="true" />
            <input defaultValue="내가 예전에 Lambda와 DB connection 공부한 적 있어?" aria-label="자료 검색" />
          </div>
          <button className="primary-button">
            <FolderUp size={18} aria-hidden="true" />
            폴더 업로드
          </button>
        </header>

        <div className="content-grid">
          <section className="library-column">
            <div className="library-header">
              <div>
                <p className="eyebrow">Personal RAG Library</p>
                <h2>클라우드컴퓨팅</h2>
              </div>
              <button className="icon-button strong" title="자료 더보기">
                <MoreHorizontal size={19} aria-hidden="true" />
              </button>
            </div>

            <div className="upload-strip glass-panel">
              <div className="upload-icon">
                <UploadCloud size={22} aria-hidden="true" />
              </div>
              <div>
                <strong>2025-2 수업자료 폴더</strong>
                <p>18 files · 246 chunks · 3 notes</p>
              </div>
              <span className="sync-badge">
                <CheckCircle2 size={15} aria-hidden="true" />
                indexed
              </span>
            </div>

            <div className="document-list">
              {documents.map((document) => (
                <article className="document-card glass-panel" key={document.title}>
                  <div className={`document-accent ${document.tone}`} />
                  <div className="document-main">
                    <div>
                      <h3>{document.title}</h3>
                      <p>{document.meta}</p>
                    </div>
                    <span className={document.status === "DONE" ? "status done" : "status indexing"}>
                      {document.status === "DONE" ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                      {document.status === "DONE" ? "완료" : "인덱싱"}
                    </span>
                  </div>
                  <button className="icon-button" title="문서 열기">
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>

            <section className="result-panel glass-panel" aria-labelledby="result-heading">
              <div className="section-heading wide">
                <div>
                  <span id="result-heading">검색 결과</span>
                  <p>3개 자료에서 연결된 흔적</p>
                </div>
                <span className="source-pill">
                  <ShieldCheck size={14} aria-hidden="true" />
                  내 자료만
                </span>
              </div>
              <div className="result-list">
                {results.map((result) => (
                  <article className="result-card" key={result.title}>
                    <div className="result-meta">
                      <FileText size={16} aria-hidden="true" />
                      <span>{result.title}</span>
                      <strong>{result.page}</strong>
                      <em>{result.score}</em>
                    </div>
                    <p>{result.body}</p>
                  </article>
                ))}
              </div>
            </section>
          </section>

          <aside className="assistant-column">
            <section className="agent-card glass-panel">
              <div className="agent-header">
                <div className="agent-icon">
                  <BrainCircuit size={22} aria-hidden="true" />
                </div>
                <div>
                  <p className="eyebrow">Serverless Agent</p>
                  <h2>기억 탐색</h2>
                </div>
              </div>

              <div className="thinking-loop" aria-live="polite">
                <Sparkles size={16} aria-hidden="true" />
                <span>CloudShelf가 관련 기억을 훑는 중</span>
              </div>

              <div className="answer-box">
                <MessageSquareText size={18} aria-hidden="true" />
                <p>
                  예전에 Lambda와 DB connection을 함께 공부한 흔적이 있어요. 가장 가까운 자료는 클라우드컴퓨팅
                  7주차와 Spring HikariCP 실습 메모입니다.
                </p>
              </div>

              <div className="memory-stack">
                <div>
                  <span>근거 chunks</span>
                  <strong>5</strong>
                </div>
                <div>
                  <span>메모 연결</span>
                  <strong>3</strong>
                </div>
                <div>
                  <span>응답 시간</span>
                  <strong>184ms</strong>
                </div>
              </div>
            </section>

            <section className="notes-panel glass-panel">
              <div className="section-heading wide">
                <div>
                  <span>문단 메모</span>
                  <p>자료에 붙은 학습 흔적</p>
                </div>
                <button className="icon-button strong" title="메모 추가">
                  <Plus size={17} aria-hidden="true" />
                </button>
              </div>

              <textarea defaultValue="Lambda 동시성 테스트에서는 조회 API와 AI job API를 분리해서 설명하기." aria-label="메모" />

              <div className="tag-row">
                <span>
                  <Tags size={14} aria-hidden="true" />
                  lambda
                </span>
                <span>rds</span>
                <span>load-test</span>
              </div>

              <div className="note-list">
                {notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </section>
    </main>
  );
}
