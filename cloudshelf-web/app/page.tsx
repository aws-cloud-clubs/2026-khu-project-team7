"use client";

import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { ChatHeader } from "../components/chat-header";
import { ChatThread } from "../components/chat-thread";
import { ConversationHome } from "../components/conversation-home";
import { LibraryView } from "../components/library-view";
import { NotesView } from "../components/notes-view";
import { Sidebar } from "../components/sidebar";
import {
  askQuestion,
  createNote,
  type ConversationHistoryTurn,
  type LibraryNote,
  listNotes,
  listDocuments,
  uploadDocument
} from "../lib/cloudshelf-api";
import {
  type ChatMessage,
  type Conversation,
  emptyFolders,
  fileTypeLabel,
  type FolderDocument,
  foldersFromApi,
  noteBelongsToFolder,
  type ViewMode
} from "../lib/cloudshelf-ui";

const conversations: Conversation[] = [];
const initialMessagesByThread: Record<string, ChatMessage[]> = {};
const MAX_HISTORY_TURNS = 6;
const REVEAL_CHUNK_SIZE = 18;
const REVEAL_INTERVAL_MS = 18;

function recentConversationHistory(messages: ChatMessage[]): ConversationHistoryTurn[] {
  return messages
    .filter((message) => message.body && message.status !== "failed" && message.status !== "thinking")
    .slice(-MAX_HISTORY_TURNS)
    .map((message) => ({
      content: message.body,
      role: message.role
    }));
}

export default function Home() {
  const [activeView, setActiveView] = useState<ViewMode>("chat");
  const [folderItems, setFolderItems] = useState(emptyFolders);
  const [selectedFolderName, setSelectedFolderName] = useState(emptyFolders[0].name);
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
    folderItems.find((folder) => folder.name === selectedFolderName) ?? folderItems[0] ?? emptyFolders[0];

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
    () => noteItems.filter((note) => noteBelongsToFolder(note, selectedFolder.name)),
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
    void listDocuments()
      .then((documents) => {
        const folders = foldersFromApi(documents);
        const nextFolders = folders.length ? folders : emptyFolders;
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
        const type = fileTypeLabel(file.name);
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

  async function revealAssistantAnswer(threadId: string, messageId: string, answer: string, sources: ChatMessage["sources"]) {
    updateMessage(threadId, messageId, {
      body: "",
      progress: undefined,
      sources: [],
      status: "thinking"
    });

    for (let index = REVEAL_CHUNK_SIZE; index < answer.length; index += REVEAL_CHUNK_SIZE) {
      updateMessage(threadId, messageId, {
        body: answer.slice(0, index)
      });
      await wait(REVEAL_INTERVAL_MS);
    }

    updateMessage(threadId, messageId, {
      body: answer,
      sources,
      status: "ready"
    });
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
    const history = recentConversationHistory(threadMessages);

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
        history,
        ({ message }) => updateMessage(threadKey, assistantMessageId, { progress: message })
      );
      await revealAssistantAnswer(threadKey, assistantMessageId, result.answer, result.sources);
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
      <Sidebar
        activeView={activeView}
        folderItems={folderItems}
        onFileSelection={handleFileSelection}
        onSelectFolder={(folderName) => {
          setSelectedFolderName(folderName);
          setActiveConversationId(null);
          if (activeView === "chat") {
            setActiveView("library");
          }
        }}
        onSelectView={(view) => {
          setActiveView(view);
          setActiveConversationId(null);
        }}
        onUploadClick={() => uploadInputRef.current?.click()}
        selectedFolder={selectedFolder}
        uploadInputRef={uploadInputRef}
      />

      <section className="chat-shell">
        <ChatHeader
          headerTitle={headerTitle}
          isThreadOpen={isThreadOpen}
          onScopeClick={() => {
            if (isThreadOpen) {
              setActiveConversationId(null);
              return;
            }
            setActiveView("chat");
          }}
        />

        {activeView === "chat" && isThreadOpen ? (
          <ChatThread
            composerValue={composerValue}
            onComposerChange={setComposerValue}
            onQuestionSubmit={handleQuestionSubmit}
            onUploadClick={() => uploadInputRef.current?.click()}
            threadMessages={threadMessages}
            threadScope={threadScope}
            threadTitle={threadTitle}
          />
        ) : activeView === "library" ? (
          <LibraryView libraryError={libraryError} onUploadClick={() => uploadInputRef.current?.click()} selectedFolder={selectedFolder} />
        ) : activeView === "notes" ? (
          <NotesView
            noteError={noteError}
            noteValue={noteValue}
            notesLoaded={notesLoaded}
            onNoteChange={setNoteValue}
            onNoteSubmit={handleNoteSubmit}
            scopedNotes={scopedNotes}
            selectedFolder={selectedFolder}
          />
        ) : (
          <ConversationHome
            onOpenConversation={openConversation}
            onSelectConversation={(conversationId) => {
              setActiveConversationId(conversationId);
              setActiveView("chat");
            }}
            selectedFolder={selectedFolder}
            visibleConversations={visibleConversations}
          />
        )}
      </section>
    </main>
  );
}

function wait(durationMs: number) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}
