import { sleep } from "k6";

import { askQuestion, ensureConfig } from "./common.js";

ensureConfig();

const collection = __ENV.CLOUDSHELF_COLLECTION || undefined;
const question = __ENV.CLOUDSHELF_TEST_QUESTION || "두 자료에서 공통적으로 설명하는 핵심 개념을 비교해서 알려줘";

export const options = {
  scenarios: {
    ai_inference_burst: {
      executor: "ramping-arrival-rate",
      startRate: 1,
      timeUnit: "1m",
      preAllocatedVUs: 20,
      maxVUs: 50,
      stages: [
        { duration: "1m", target: 2 },
        { duration: "1m", target: 8 },
        { duration: "1m", target: 2 }
      ]
    }
  },
  thresholds: {
    "http_req_failed{endpoint:questions}": ["rate<0.05"],
    "http_req_duration{endpoint:questions}": ["p(95)<1000"]
  }
};

export default function () {
  askQuestion(question, collection, { scenario: "ai-inference-optional" });
  sleep(1);
}
