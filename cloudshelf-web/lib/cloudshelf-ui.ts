import { type LibraryDocument, type LibraryNote, type QuestionSource } from "./cloudshelf-api";

export type FolderDocument = {
  id: string;
  title: string;
  meta: string;
  status: "ready" | "indexing" | "failed";
};

export type FolderItem = {
  documents: FolderDocument[];
  name: string;
};

export type Conversation = {
  id: string;
  title: string;
  preview: string;
  updatedAt: string;
  scope: "general" | "folder";
  folderName?: string;
};

export type ChatMessage = {
  body: string;
  id: string;
  progress?: string;
  role: "assistant" | "user";
  sources?: QuestionSource[];
  status?: "failed" | "ready" | "thinking";
};

export type ViewMode = "chat" | "library" | "notes";

export const emptyFolders: FolderItem[] = [{ name: "내 자료함", documents: [] }];

export const quickPrompts = [
  "시험 전에 봐야 할 개념만 정리해줘",
  "Lambda와 DB 연결에서 병목이 어디였지?",
  "이 발표에서 강조할 인프라 포인트는?"
];

export function folderDocumentFromApi(document: LibraryDocument): FolderDocument {
  const type = fileTypeLabel(document.title);
  const status = document.status === "DONE" ? "ready" : document.status === "FAILED" ? "failed" : "indexing";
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

export function foldersFromApi(documents: LibraryDocument[]) {
  const grouped = new Map<string, FolderDocument[]>();
  for (const document of documents) {
    const items = grouped.get(document.collection) ?? [];
    items.push(folderDocumentFromApi(document));
    grouped.set(document.collection, items);
  }
  return Array.from(grouped.entries()).map(([name, items]) => ({ name, documents: items }));
}

export function fileTypeLabel(fileName: string) {
  return fileName.split(".").pop()?.toUpperCase() || "FILE";
}

export function formatNoteTime(timestamp: number) {
  return new Date(timestamp * 1000).toLocaleString("ko-KR", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short"
  });
}

export function noteBelongsToFolder(note: LibraryNote, folderName: string) {
  return !note.tags?.length || note.tags.includes(folderName);
}
