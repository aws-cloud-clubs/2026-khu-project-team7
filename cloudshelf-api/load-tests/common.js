import http from "k6/http";
import { check } from "k6";

export const apiUrl = (__ENV.CLOUDSHELF_API_URL || "").replace(/\/$/, "");
export const userId = __ENV.CLOUDSHELF_USER_ID || "load-test-user@example.com";
export const apiSecret = __ENV.CLOUDSHELF_API_SECRET || "";

export function ensureConfig() {
  if (!apiUrl) {
    throw new Error("CLOUDSHELF_API_URL is required");
  }
}

export function apiHeaders(extra = {}) {
  const headers = {
    "Content-Type": "application/json",
    "x-cloudshelf-user": userId,
    ...extra
  };
  if (apiSecret) {
    headers["x-cloudshelf-api-secret"] = apiSecret;
  }
  return headers;
}

export function getDocuments(tags = {}) {
  const response = http.get(`${apiUrl}/documents`, {
    headers: apiHeaders(),
    tags: { endpoint: "documents", ...tags }
  });
  check(response, {
    "documents status is 200": (res) => res.status === 200
  });
  return response;
}

export function askQuestion(question, collection, tags = {}) {
  const response = http.post(
    `${apiUrl}/questions`,
    JSON.stringify({ collection, question }),
    {
      headers: apiHeaders(),
      tags: { endpoint: "questions", ...tags }
    }
  );
  check(response, {
    "question queued": (res) => res.status === 202
  });
  return response;
}
