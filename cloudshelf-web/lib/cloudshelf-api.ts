const API_URL = process.env.NEXT_PUBLIC_CLOUDSHELF_API_URL?.replace(/\/$/, "");
const USER_ID = process.env.NEXT_PUBLIC_CLOUDSHELF_USER_ID ?? "demo-user";
const POLL_INTERVAL_MS = 1_500;
const MAX_POLL_ATTEMPTS = 120;

export type UploadProgress = {
  message: string;
  phase: "uploading" | "queued" | "processing";
};

export type UploadResult = {
  chunkCount: number;
  documentId: string;
  mode: "api" | "demo";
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
    error?: string;
    phase?: string;
    status: "QUEUED" | "PROCESSING" | "DONE" | "FAILED";
  } | null;
};

type DocumentResponse = {
  document: {
    chunkCount?: number;
  } | null;
};

export function isApiConfigured() {
  return Boolean(API_URL);
}

export async function uploadDocument(
  file: File,
  folderName: string,
  onProgress: (progress: UploadProgress) => void
): Promise<UploadResult> {
  if (!API_URL) {
    return simulateUpload(file, onProgress);
  }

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

  await waitForJob(processJob.jobId, onProgress);
  const document = await request<DocumentResponse>(`/documents/${upload.documentId}`);

  return {
    chunkCount: document.document?.chunkCount ?? 0,
    documentId: upload.documentId,
    mode: "api"
  };
}

async function waitForJob(jobId: string, onProgress: (progress: UploadProgress) => void) {
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
    const response = await request<JobResponse>(`/jobs/${jobId}`);
    if (!response.job) {
      throw new Error("Job not found");
    }
    if (response.job.status === "DONE") {
      return;
    }
    if (response.job.status === "FAILED") {
      throw new Error(response.job.error || "Document processing failed");
    }

    onProgress({
      message: progressMessage(response.job.phase),
      phase: response.job.status === "QUEUED" ? "queued" : "processing"
    });
    await wait(POLL_INTERVAL_MS);
  }

  throw new Error("Document processing timed out");
}

async function simulateUpload(file: File, onProgress: (progress: UploadProgress) => void): Promise<UploadResult> {
  const documentId = `demo-${crypto.randomUUID()}`;
  const chunkCount = Math.max(8, Math.ceil(file.size / 1_200));

  onProgress({ phase: "uploading", message: "업로드 중" });
  await wait(650);
  onProgress({ phase: "queued", message: "읽기 대기 중" });
  await wait(700);
  onProgress({ phase: "processing", message: "읽는 중" });
  await wait(1_300);

  return { chunkCount, documentId, mode: "demo" };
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
  return "읽는 중";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-cloudshelf-user": USER_ID,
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
