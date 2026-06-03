const API_URL = "/api/cloudshelf";
const POLL_INTERVAL_MS = 1_500;
const DOCUMENT_MAX_POLL_ATTEMPTS = 620;
const QUESTION_MAX_POLL_ATTEMPTS = 240;

export type LibraryDocument = {
  chunkCount?: number;
  collection: string;
  contentType: string;
  documentId: string;
  status: "WAITING_UPLOAD" | "QUEUED" | "PROCESSING" | "DONE" | "FAILED";
  title: string;
};

export type UploadProgress = {
  message: string;
  phase: "uploading" | "queued" | "processing";
};

export type UploadResult = {
  chunkCount: number;
  documentId: string;
};

export type QuestionProgress = {
  message: string;
};

export type ConversationHistoryTurn = {
  content: string;
  role: "assistant" | "user";
};

export type QuestionSource = {
  chunkId: string;
  documentId: string;
  score?: number;
  text?: string;
  title: string;
};

export type QuestionResult = {
  answer: string;
  sources: QuestionSource[];
};

export type LibraryNote = {
  body: string;
  createdAt: number;
  documentId?: string;
  noteId: string;
  selectedText?: string;
  tags?: string[];
};

type UploadUrlResponse = {
  documentId: string;
  uploadUrl: string;
};

type ProcessDocumentResponse = {
  jobId: string;
};

type JobResponse = {
  job: {
    answer?: string;
    error?: string;
    phase?: string;
    sources?: QuestionSource[];
    status: "QUEUED" | "PROCESSING" | "DONE" | "FAILED";
  } | null;
};

type DocumentResponse = {
  document: LibraryDocument | null;
};

type DocumentsResponse = {
  documents: LibraryDocument[];
};

type NotesResponse = {
  notes: LibraryNote[];
};

type NoteResponse = {
  note: LibraryNote;
};

export async function listDocuments() {
  return (await request<DocumentsResponse>("/documents")).documents;
}

export async function uploadDocument(
  file: File,
  folderName: string,
  onProgress: (progress: UploadProgress) => void
): Promise<UploadResult> {
  onProgress({ phase: "uploading", message: "업로드 중" });
  const upload = await request<UploadUrlResponse>("/documents/upload-url", {
    body: JSON.stringify({
      collection: folderName,
      contentType: file.type || "application/octet-stream",
      fileName: file.name
    }),
    method: "POST"
  });

  const uploadResponse = await fetch(upload.uploadUrl, {
    body: file,
    headers: {
      "Content-Type": file.type || "application/octet-stream"
    },
    method: "PUT"
  });
  if (!uploadResponse.ok) {
    throw new Error("S3 upload failed");
  }

  onProgress({ phase: "queued", message: "읽기 대기 중" });
  const processJob = await request<ProcessDocumentResponse>(`/documents/${upload.documentId}/process`, {
    method: "POST"
  });

  await waitForJob(
    processJob.jobId,
    (message) => {
      onProgress({ message, phase: "processing" });
    },
    DOCUMENT_MAX_POLL_ATTEMPTS
  );
  const document = await request<DocumentResponse>(`/documents/${upload.documentId}`);

  return {
    chunkCount: document.document?.chunkCount ?? 0,
    documentId: upload.documentId
  };
}

export async function askQuestion(
  question: string,
  folderName: string | undefined,
  history: ConversationHistoryTurn[],
  onProgress: (progress: QuestionProgress) => void
): Promise<QuestionResult> {
  onProgress({ message: "질문을 대기열에 담는 중" });
  const questionJob = await request<ProcessDocumentResponse>("/questions", {
    body: JSON.stringify({ collection: folderName, history, question }),
    method: "POST"
  });
  const job = await waitForJob(questionJob.jobId, (message) => onProgress({ message }), QUESTION_MAX_POLL_ATTEMPTS);

  return {
    answer: job.answer || "답변을 만들지 못했어요. 잠시 뒤 다시 질문해 주세요.",
    sources: job.sources ?? []
  };
}

export async function listNotes() {
  return (await request<NotesResponse>("/notes")).notes;
}

export async function createNote(body: string, tags: string[] = []) {
  return (
    await request<NoteResponse>("/notes", {
      body: JSON.stringify({ body, tags }),
      method: "POST"
    })
  ).note;
}

async function waitForJob(jobId: string, onProgress: (message: string) => void, maxPollAttempts: number) {
  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    const response = await request<JobResponse>(`/jobs/${jobId}`);
    if (!response.job) {
      throw new Error("Job not found");
    }
    if (response.job.status === "DONE") {
      return response.job;
    }
    if (response.job.status === "FAILED") {
      throw new Error(response.job.error || "Document processing failed");
    }

    onProgress(progressMessage(response.job.phase));
    await wait(POLL_INTERVAL_MS);
  }

  throw new Error("Document processing timed out");
}

function progressMessage(phase?: string) {
  if (phase === "FETCHING_DOCUMENT") {
    return "파일 불러오는 중";
  }
  if (phase === "EXTRACTING_TEXT") {
    return "텍스트 읽는 중";
  }
  if (phase === "EMBEDDING_CHUNKS") {
    return "기억에 담는 중";
  }
  if (phase === "LOADING_MEMORY") {
    return "자료를 불러오는 중";
  }
  if (phase === "RETRIEVING_SOURCES") {
    return "관련 근거를 찾는 중";
  }
  if (phase === "GENERATING_ANSWER") {
    return "근거를 바탕으로 답변하는 중";
  }
  return "읽는 중";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers
    }
  });

  if (!response.ok) {
    throw new Error(`CloudShelf API request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function wait(durationMs: number) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}
