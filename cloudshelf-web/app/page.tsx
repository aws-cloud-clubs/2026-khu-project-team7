"use client";

import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  Folder,
  Globe2,
  Home as HomeIcon,
  Library,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  Upload
} from "lucide-react";
import {
  askQuestion,
  createNote,
  isApiConfigured,
  type LibraryNote,
  type LibraryDocument,
  listNotes,
  listDocuments,
  type QuestionSource,
  uploadDocument
} from "../lib/cloudshelf-api";

type FolderDocument = {
  id: string;
  title: string;
  meta: string;
  status: "ready" | "indexing" | "failed";
};

type Conversation = {
  id: string;
  title: string;
  preview: string;
  updatedAt: string;
  scope: "general" | "folder";
  folderName?: string;
};

type ChatMessage = {
  body: string;
  id: string;
  progress?: string;
  role: "assistant" | "user";
  sources?: QuestionSource[];
  status?: "failed" | "ready" | "thinking";
};

type ViewMode = "chat" | "library" | "notes";

const emptyApiFolders: Array<{ name: string; documents: FolderDocument[] }> = [
  { name: "새 자료함", documents: [] }
];

const initialFolders: Array<{ name: string; documents: FolderDocument[] }> = [
  {
    name: "클라우드컴퓨팅",
    documents: [
      { id: "cloud-agent", title: "서버리스 AI Agent 강의자료", meta: "PDF · 읽는 중", status: "indexing" },
      { id: "cloud-rds", title: "Lambda와 RDS 연결 패턴", meta: "PDF · 42 chunks", status: "ready" },
      { id: "cloud-watch", title: "CloudWatch 비용 알람 정리", meta: "MD · 16 chunks", status: "ready" },
      { id: "cloud-k6", title: "k6 부하 테스트 시나리오", meta: "TXT · 21 chunks", status: "ready" },
      { id: "cloud-sqs", title: "API Gateway와 SQS 설계", meta: "PDF · 28 chunks", status: "ready" },
      { id: "cloud-budget", title: "AWS Budget 설정 캡처", meta: "PNG · 첨부됨", status: "ready" },
      { id: "cloud-bedrock", title: "Bedrock RAG 발표 메모", meta: "MD · 읽는 중", status: "indexing" }
    ]
  },
  {
    name: "데이터베이스",
    documents: [
      { id: "db-hikari", title: "Spring HikariCP 실습 메모", meta: "MD · 14 chunks", status: "ready" },
      { id: "db-normalization", title: "정규화와 트랜잭션 정리", meta: "TXT · 23 chunks", status: "ready" },
      { id: "db-index", title: "인덱스 실행 계획 과제", meta: "PDF · 35 chunks", status: "ready" },
      { id: "db-lock", title: "락과 격리수준 강의자료", meta: "PDF · 읽는 중", status: "indexing" },
      { id: "db-nosql", title: "NoSQL 비교표", meta: "XLSX · 8 chunks", status: "ready" }
    ]
  },
  {
    name: "운영체제",
    documents: [
      { id: "os-process", title: "프로세스와 스레드", meta: "PDF · 31 chunks", status: "ready" },
      { id: "os-memory", title: "메모리 관리 복습", meta: "PDF · 읽는 중", status: "indexing" },
      { id: "os-schedule", title: "스케줄링 알고리즘 표", meta: "MD · 12 chunks", status: "ready" },
      { id: "os-filesystem", title: "파일 시스템 발표자료", meta: "PPT · 19 chunks", status: "ready" }
    ]
  },
  {
    name: "AI Agent 세미나",
    documents: [
      { id: "agent-loop", title: "Agent Loop in Nutshell", meta: "PDF · 17 chunks", status: "ready" },
      { id: "agent-macmini", title: "MacMini 없는 서버리스 에이전트", meta: "PDF · 읽는 중", status: "indexing" },
      { id: "agent-queue", title: "Webhook과 Queue 비교", meta: "MD · 9 chunks", status: "ready" },
      { id: "agent-repo", title: "serverless-agent 레포 메모", meta: "MD · 11 chunks", status: "ready" }
    ]
  }
];

const conversations: Conversation[] = [
  {
    id: "cloud-db-connection",
    title: "Lambda와 DB connection 정리",
    preview: "RDS Proxy, connection pool, SQS로 무거운 작업을 분리하는 이유를 묻던 대화",
    updatedAt: "방금",
    scope: "folder",
    folderName: "클라우드컴퓨팅"
  },
  {
    id: "project-presentation",
    title: "프로젝트 발표 흐름",
    preview: "왜 이 서비스를 만들었는지, 아키텍처와 운영 계획을 10분 안에 설명하는 구성",
    updatedAt: "오늘",
    scope: "general"
  },
  {
    id: "db-index-review",
    title: "인덱스 실행 계획 복습",
    preview: "실행 계획에서 full scan과 index range scan을 구분하는 기준",
    updatedAt: "어제",
    scope: "folder",
    folderName: "데이터베이스"
  },
  {
    id: "agent-serverless",
    title: "서버리스 에이전트 강의 메모",
    preview: "Agent loop, event queue, webhook 구조가 우리 서비스와 어디까지 닮았는지 비교",
    updatedAt: "5월 31일",
    scope: "folder",
    folderName: "AI Agent 세미나"
  }
];

const initialMessagesByThread: Record<string, ChatMessage[]> = {
  "cloud-db-connection": [
    {
      body: "내가 예전에 Lambda와 DB connection 공부한 적 있어?",
      id: "cloud-db-question",
      role: "user"
    },
    {
      body: "있어요. 클라우드컴퓨팅 자료에서는 Lambda 동시성이 늘 때 DB connection이 같이 증가하는 문제가 반복해서 나옵니다. 정리하면 RDS Proxy나 connection pool 설정으로 DB 앞단을 완충하고, 무거운 처리는 queue로 넘기는 방향으로 공부했어요.",
      id: "cloud-db-answer",
      role: "assistant",
      sources: [
        { chunkId: "chunk-0018", documentId: "cloud-agent", title: "클라우드컴퓨팅 7주차" },
        { chunkId: "chunk-0004", documentId: "cloud-rds", title: "Spring HikariCP 실습" },
        { chunkId: "chunk-0007", documentId: "cloud-sqs", title: "ICAC 인프라 설계" }
      ],
      status: "ready"
    }
  ]
};

const quickPrompts = [
  "시험 전에 봐야 할 개념만 정리해줘",
  "Lambda와 DB 연결에서 병목이 어디였지?",
  "이 발표에서 강조할 인프라 포인트는?"
];

function folderDocumentFromApi(document: LibraryDocument): FolderDocument {
  const type = document.title.split(".").pop()?.toUpperCase() || "FILE";
  const status =
    document.status === "DONE" ? "ready" : document.status === "FAILED" ? "failed" : "indexing";
  const message =
    document.status === "DONE"
      ? `${document.chunkCount ?? 0} chunks`
      : document.status === "WAITING_UPLOAD"
        ? "업로드 대기 중"
        : document.status === "QUEUED"
          ? "읽기 대기 중"
          : document.status === "FAILED"
            ? "처리 실패"
            : "읽는 중";

  return {
    id: document.documentId,
    meta: `${type} · ${message}`,
    status,
    title: document.title
  };
}

function foldersFromApi(documents: LibraryDocument[]) {
  const grouped = new Map<string, FolderDocument[]>();
  for (const document of documents) {
    const items = grouped.get(document.collection) ?? [];
    items.push(folderDocumentFromApi(document));
    grouped.set(document.collection, items);
  }
  return Array.from(grouped.entries()).map(([name, items]) => ({ name, documents: items }));
}

function formatNoteTime(timestamp: number) {
  return new Date(timestamp * 1000).toLocaleString("ko-KR", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short"
  });
}

export default function Home() {
  const [activeView, setActiveView] = useState<ViewMode>("chat");
  const [folderItems, setFolderItems] = useState(() => (isApiConfigured() ? emptyApiFolders : initialFolders));
  const [selectedFolderName, setSelectedFolderName] = useState(() =>
    isApiConfigured() ? emptyApiFolders[0].name : initialFolders[0].name
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [composerValue, setComposerValue] = useState("");
  const [conversationItems, setConversationItems] = useState(conversations);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [messagesByThread, setMessagesByThread] = useState(initialMessagesByThread);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteItems, setNoteItems] = useState<LibraryNote[]>([]);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [noteValue, setNoteValue] = useState("");
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const selectedFolder =
    folderItems.find((folder) => folder.name === selectedFolderName) ?? folderItems[0] ?? emptyApiFolders[0];

  const visibleConversations = useMemo(() => {
    return [...conversationItems].sort((left, right) => {
      const leftPriority = left.scope === "folder" && left.folderName === selectedFolder.name ? 0 : 1;
      const rightPriority = right.scope === "folder" && right.folderName === selectedFolder.name ? 0 : 1;
      return leftPriority - rightPriority;
    });
  }, [conversationItems, selectedFolder.name]);

  const activeConversation = conversationItems.find((conversation) => conversation.id === activeConversationId);
  const isThreadOpen = Boolean(activeConversation);
  const threadTitle = activeConversation?.title ?? "대화";
  const threadScope =
    activeConversation?.scope === "general" ? "일반 대화" : activeConversation?.folderName ?? selectedFolder.name;
  const threadKey = activeConversationId ?? "conversation-home";
  const threadMessages = messagesByThread[threadKey] ?? [];
  const scopedNotes = useMemo(
    () => noteItems.filter((note) => !note.tags?.length || note.tags.includes(selectedFolder.name)),
    [noteItems, selectedFolder.name]
  );
  const headerTitle = isThreadOpen
    ? threadTitle
    : activeView === "library"
      ? "자료함"
      : activeView === "notes"
        ? "메모"
        : "대화";

  useEffect(() => {
    if (!isApiConfigured()) {
      return;
    }

    void listDocuments()
      .then((documents) => {
        if (!documents) {
          return;
        }
        const folders = foldersFromApi(documents);
        const nextFolders = folders.length ? folders : emptyApiFolders;
        setLibraryError(null);
        setFolderItems(nextFolders);
        setSelectedFolderName((current) =>
          nextFolders.some((folder) => folder.name === current) ? current : nextFolders[0].name
        );
      })
      .catch(() => {
        setLibraryError("자료 목록을 불러오지 못했어요. API 설정을 확인해 주세요.");
      });
  }, []);

  useEffect(() => {
    if (activeView !== "notes" || notesLoaded) {
      return;
    }
    if (!isApiConfigured()) {
      setNotesLoaded(true);
      return;
    }

    void listNotes()
      .then((notes) => {
        setNoteItems(notes ?? []);
        setNoteError(null);
        setNotesLoaded(true);
      })
      .catch(() => {
        setNoteError("메모를 불러오지 못했어요.");
        setNotesLoaded(true);
      });
  }, [activeView, notesLoaded]);

  function updateDocument(folderName: string, documentId: string, update: Partial<FolderDocument>) {
    setFolderItems((currentFolders) =>
      currentFolders.map((folder) =>
        folder.name === folderName
          ? {
              ...folder,
              documents: folder.documents.map((document) =>
                document.id === documentId ? { ...document, ...update } : document
              )
            }
          : folder
      )
    );
  }

  async function processFiles(files: File[]) {
    const folderName = selectedFolder.name;

    await Promise.all(
      files.map(async (file) => {
        const documentId = `upload-${crypto.randomUUID()}`;
        const type = file.name.split(".").pop()?.toUpperCase() || "FILE";
        const document: FolderDocument = {
          id: documentId,
          meta: `${type} · 업로드 준비 중`,
          status: "indexing",
          title: file.name
        };

        setFolderItems((currentFolders) =>
          currentFolders.map((folder) =>
            folder.name === folderName ? { ...folder, documents: [document, ...folder.documents] } : folder
          )
        );

        try {
          const result = await uploadDocument(file, folderName, (progress) => {
            updateDocument(folderName, documentId, { meta: `${type} · ${progress.message}` });
          });
          updateDocument(folderName, documentId, {
            id: result.documentId,
            meta: `${type} · ${result.chunkCount} chunks`,
            status: "ready"
          });
        } catch {
          updateDocument(folderName, documentId, {
            meta: `${type} · 업로드 실패`,
            status: "failed"
          });
        }
      })
    );
  }

  function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length) {
      void processFiles(files);
    }
  }

  function openConversation(scope: Conversation["scope"]) {
    const folderName = scope === "folder" ? selectedFolder.name : undefined;
    const id = `thread-${crypto.randomUUID()}`;
    const conversation: Conversation = {
      folderName,
      id,
      preview: "첫 질문을 기다리는 중",
      scope,
      title: scope === "general" ? "새 일반 대화" : `${folderName} 새 대화`,
      updatedAt: "방금"
    };

    setConversationItems((currentConversations) => [conversation, ...currentConversations]);
    setMessagesByThread((currentThreads) => ({ ...currentThreads, [id]: [] }));
    setActiveConversationId(id);
    setActiveView("chat");
  }

  function updateMessage(threadId: string, messageId: string, update: Partial<ChatMessage>) {
    setMessagesByThread((currentThreads) => ({
      ...currentThreads,
      [threadId]: (currentThreads[threadId] ?? []).map((message) =>
        message.id === messageId ? { ...message, ...update } : message
      )
    }));
  }

  async function handleQuestionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = composerValue.trim();
    if (!question || !isThreadOpen) {
      return;
    }

    const assistantMessageId = `answer-${crypto.randomUUID()}`;
    const userMessage: ChatMessage = {
      body: question,
      id: `question-${crypto.randomUUID()}`,
      role: "user"
    };
    const assistantMessage: ChatMessage = {
      body: "",
      id: assistantMessageId,
      progress: "질문을 준비하는 중",
      role: "assistant",
      status: "thinking"
    };

    setComposerValue("");
    setMessagesByThread((currentThreads) => ({
      ...currentThreads,
      [threadKey]: [...(currentThreads[threadKey] ?? []), userMessage, assistantMessage]
    }));
    setConversationItems((currentConversations) =>
      currentConversations.map((conversation) =>
        conversation.id === threadKey
          ? {
              ...conversation,
              preview: question,
              title: conversation.title.startsWith("새 ") ? question.slice(0, 28) : conversation.title,
              updatedAt: "방금"
            }
          : conversation
      )
    );

    try {
      const result = await askQuestion(
        question,
        threadScope === "일반 대화" ? undefined : threadScope,
        ({ message }) => updateMessage(threadKey, assistantMessageId, { progress: message })
      );
      updateMessage(threadKey, assistantMessageId, {
        body: result.answer,
        progress: undefined,
        sources: result.sources,
        status: "ready"
      });
    } catch {
      updateMessage(threadKey, assistantMessageId, {
        body: "답변을 불러오지 못했어요. 잠시 뒤 다시 질문해 주세요.",
        progress: undefined,
        status: "failed"
      });
    }
  }

  async function handleNoteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = noteValue.trim();
    if (!body) {
      return;
    }

    try {
      const note = await createNote(body, [selectedFolder.name]);
      setNoteItems((currentNotes) => [note, ...currentNotes]);
      setNoteValue("");
      setNoteError(null);
    } catch {
      setNoteError("메모를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="workspace-title">
          <div className="workspace-mark">C</div>
          <div>
            <h1>CloudShelf</h1>
            <p>study memory</p>
          </div>
        </div>

        <nav className="primary-nav" aria-label="CloudShelf navigation">
          <button
            className={activeView === "chat" ? "nav-item active" : "nav-item"}
            onClick={() => {
              setActiveView("chat");
              setActiveConversationId(null);
            }}
            type="button"
          >
            <MessageCircle size={16} aria-hidden="true" />
            대화
          </button>
          <button
            className={activeView === "library" ? "nav-item active" : "nav-item"}
            onClick={() => {
              setActiveView("library");
              setActiveConversationId(null);
            }}
            type="button"
          >
            <Library size={16} aria-hidden="true" />
            자료함
          </button>
          <button
            className={activeView === "notes" ? "nav-item active" : "nav-item"}
            onClick={() => {
              setActiveView("notes");
              setActiveConversationId(null);
            }}
            type="button"
          >
            <BookOpen size={16} aria-hidden="true" />
            메모
          </button>
        </nav>

        <section className="sidebar-block" aria-labelledby="folders">
          <div className="block-heading">
            <span id="folders">자료 폴더</span>
            <button className="icon-button" title="폴더 추가" type="button">
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="folder-list">
            {folderItems.map((folder) => (
              <button
                className={folder.name === selectedFolder.name ? "folder active" : "folder"}
                key={folder.name}
                onClick={() => {
                  setSelectedFolderName(folder.name);
                  setActiveConversationId(null);
                  if (activeView === "chat") {
                    setActiveView("library");
                  }
                }}
                type="button"
              >
                <Folder size={15} aria-hidden="true" />
                <span>{folder.name}</span>
                <small>{folder.documents.length}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="sidebar-block folder-documents" aria-labelledby="folder-documents">
          <div className="block-heading">
            <span id="folder-documents">{selectedFolder.name} 자료</span>
          </div>

          <div className="document-list">
            {selectedFolder.documents.map((document) => (
              <button className="document-item" key={document.id} type="button">
                <FileText size={15} aria-hidden="true" />
                <span>
                  <strong>{document.title}</strong>
                  <small>{document.meta}</small>
                </span>
                {document.status === "ready" ? (
                  <CheckCircle2 className="ready-icon" size={14} aria-hidden="true" />
                ) : document.status === "failed" ? (
                  <AlertCircle className="failed-icon" size={14} aria-hidden="true" />
                ) : (
                  <Clock className="indexing-icon" size={14} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
        </section>

        <section className="upload-panel" aria-labelledby="upload-title">
          <input
            ref={uploadInputRef}
            accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
            className="file-input"
            multiple
            onChange={handleFileSelection}
            type="file"
          />
          <div>
            <span id="upload-title">{selectedFolder.name}</span>
            <strong>이 폴더에 자료 추가</strong>
          </div>
          <button className="upload-drop" onClick={() => uploadInputRef.current?.click()} type="button">
            <Upload size={16} aria-hidden="true" />
            <span>PDF, TXT, MD 업로드</span>
          </button>
        </section>
      </aside>

      <section className="chat-shell">
        <header className="chat-header">
          <button
            className="scope-button"
            onClick={() => {
              if (isThreadOpen) {
                setActiveConversationId(null);
                return;
              }
              setActiveView("chat");
            }}
            type="button"
          >
            {isThreadOpen ? <ArrowLeft size={16} aria-hidden="true" /> : <HomeIcon size={16} aria-hidden="true" />}
            {headerTitle}
          </button>

          <div className="header-actions">
            <button className="scope-pill active" type="button">
              <Folder size={14} aria-hidden="true" />
              {threadScope === "일반 대화" ? "일반" : threadScope}
            </button>
            <button className="scope-pill" type="button">
              <Globe2 size={14} aria-hidden="true" />
              전체 자료
            </button>
          </div>
        </header>

        {activeView === "chat" && isThreadOpen ? (
          <>
            <div className="chat-scroll" aria-label="CloudShelf chat">
              <section className="empty-state compact">
                <div className="sparkle-mark">
                  <Sparkles size={20} aria-hidden="true" />
                </div>
                <h2>{threadTitle}</h2>
                <p>
                  {threadScope === "일반 대화"
                    ? "자료 폴더를 고정하지 않고 전체 맥락에서 자유롭게 대화합니다."
                    : `${threadScope} 자료를 먼저 찾아보고 답합니다.`}
                </p>
              </section>

              <div className="quick-prompts">
                {quickPrompts.map((prompt) => (
                  <button key={prompt} onClick={() => setComposerValue(prompt)} type="button">
                    {prompt}
                  </button>
                ))}
              </div>

              {threadMessages.map((message) => (
                <article
                  className={message.role === "user" ? "message user-message" : "message assistant-message"}
                  key={message.id}
                >
                  <div className={message.role === "user" ? "avatar user-avatar" : "avatar assistant-avatar"}>
                    {message.role === "user" ? "나" : "C"}
                  </div>
                  <div className="message-body">
                    {message.status === "thinking" && (
                      <div className="thinking-status">
                        <span />
                        {message.progress}
                      </div>
                    )}
                    {message.body && <p className={message.status === "failed" ? "error-message" : undefined}>{message.body}</p>}
                    {Boolean(message.sources?.length) && (
                      <div className="source-list" aria-label="답변 출처">
                        {message.sources?.map((source, index) => (
                          <button key={`${source.documentId}-${source.chunkId}-${index}`} type="button">
                            <FileText size={14} aria-hidden="true" />
                            <span>{source.title}</span>
                            <small>{source.chunkId}</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <footer className="composer-wrap">
              <div className="composer-meta">
                <button type="button">
                  <Search size={14} aria-hidden="true" />
                  {threadScope === "일반 대화" ? "전체 자료에서 검색" : `${threadScope}에서 검색`}
                </button>
                <button onClick={() => uploadInputRef.current?.click()} type="button">
                  <FilePlus2 size={14} aria-hidden="true" />
                  자료 첨부
                </button>
              </div>

              <form className="composer" onSubmit={handleQuestionSubmit}>
                <button
                  className="composer-icon"
                  onClick={() => uploadInputRef.current?.click()}
                  type="button"
                  title="파일 첨부"
                >
                  <Paperclip size={18} aria-hidden="true" />
                </button>
                <textarea
                  aria-label="질문 입력"
                  onChange={(event) => setComposerValue(event.target.value)}
                  placeholder="이번 발표에서 CloudWatch랑 SQS를 왜 썼는지 짧게 설명해줘"
                  value={composerValue}
                />
                <button className="send-button" disabled={!composerValue.trim()} type="submit" title="보내기">
                  <Send size={17} aria-hidden="true" />
                </button>
              </form>
            </footer>
          </>
        ) : activeView === "library" ? (
          <div className="conversation-home" aria-label="자료함">
            <section className="conversation-panel library-panel">
              <div className="conversation-title">
                <div>
                  <p>Library</p>
                  <h2>{selectedFolder.name} 자료함</h2>
                </div>
                <button className="new-chat-button" onClick={() => uploadInputRef.current?.click()} type="button">
                  <Upload size={16} aria-hidden="true" />
                  자료 추가
                </button>
              </div>

              {libraryError && <p className="panel-alert">{libraryError}</p>}

              {selectedFolder.documents.length ? (
                <div className="library-grid">
                  {selectedFolder.documents.map((document) => (
                    <article className="library-card" key={document.id}>
                      <FileText size={18} aria-hidden="true" />
                      <span>
                        <strong>{document.title}</strong>
                        <small>{document.meta}</small>
                      </span>
                      {document.status === "ready" ? (
                        <CheckCircle2 className="ready-icon" size={16} aria-hidden="true" />
                      ) : document.status === "failed" ? (
                        <AlertCircle className="failed-icon" size={16} aria-hidden="true" />
                      ) : (
                        <Clock className="indexing-icon" size={16} aria-hidden="true" />
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel-empty">
                  <FilePlus2 size={22} aria-hidden="true" />
                  <strong>아직 자료가 없어요</strong>
                  <p>PDF, TXT, MD 파일을 올리면 S3에 저장하고 Worker가 천천히 읽어 둡니다.</p>
                  <button onClick={() => uploadInputRef.current?.click()} type="button">
                    자료 업로드
                  </button>
                </div>
              )}
            </section>
          </div>
        ) : activeView === "notes" ? (
          <div className="conversation-home" aria-label="메모">
            <section className="conversation-panel notes-panel">
              <div className="conversation-title">
                <div>
                  <p>Notes</p>
                  <h2>{selectedFolder.name} 메모</h2>
                </div>
              </div>

              <form className="note-composer" onSubmit={handleNoteSubmit}>
                <textarea
                  aria-label="메모 입력"
                  onChange={(event) => setNoteValue(event.target.value)}
                  placeholder="발표에서 강조할 점, 다시 볼 개념, 질문 후보를 적어두기"
                  value={noteValue}
                />
                <button disabled={!noteValue.trim()} type="submit">
                  메모 저장
                </button>
              </form>

              {noteError && <p className="panel-alert">{noteError}</p>}

              <div className="note-list">
                {scopedNotes.length ? (
                  scopedNotes.map((note) => (
                    <article className="note-card" key={note.noteId}>
                      <p>{note.body}</p>
                      <small>{formatNoteTime(note.createdAt)}</small>
                    </article>
                  ))
                ) : (
                  <div className="panel-empty">
                    <BookOpen size={22} aria-hidden="true" />
                    <strong>{notesLoaded ? "저장된 메모가 없어요" : "메모를 불러오는 중"}</strong>
                    <p>자료를 보다가 남길 생각을 가볍게 적어두면 발표와 복습 때 바로 꺼낼 수 있어요.</p>
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : (
          <div className="conversation-home" aria-label="대화 목록">
            <section className="conversation-panel">
              <div className="conversation-title">
                <div>
                  <p>Conversations</p>
                  <h2>대화 시작하기</h2>
                </div>
                <button className="new-chat-button" onClick={() => openConversation("general")} type="button">
                  <Plus size={16} aria-hidden="true" />
                  새 대화
                </button>
              </div>

              <div className="start-options">
                <button onClick={() => openConversation("general")} type="button">
                  <MessageSquare size={18} aria-hidden="true" />
                  <span>
                    <strong>일반 대화 시작</strong>
                    <small>특정 폴더에 묶지 않고 전체 자료와 자유롭게 대화</small>
                  </span>
                </button>
                <button onClick={() => openConversation("folder")} type="button">
                  <Folder size={18} aria-hidden="true" />
                  <span>
                    <strong>{selectedFolder.name} 맥락으로 시작</strong>
                    <small>왼쪽에서 선택한 자료 폴더를 우선 검색</small>
                  </span>
                </button>
              </div>

              <div className="conversation-list">
                {visibleConversations.map((conversation) => (
                  <button
                    className="conversation-card"
                    key={conversation.id}
                    onClick={() => {
                      setActiveConversationId(conversation.id);
                      setActiveView("chat");
                    }}
                    type="button"
                  >
                    <span className="conversation-icon">
                      {conversation.scope === "general" ? (
                        <MessageSquare size={17} aria-hidden="true" />
                      ) : (
                        <Folder size={17} aria-hidden="true" />
                      )}
                    </span>
                    <span className="conversation-copy">
                      <strong>{conversation.title}</strong>
                      <small>{conversation.preview}</small>
                    </span>
                    <span className="conversation-meta">
                      <small>{conversation.updatedAt}</small>
                      <em>{conversation.scope === "general" ? "일반" : conversation.folderName}</em>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </section>
    </main>
  );
}
