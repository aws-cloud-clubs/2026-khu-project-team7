import { sleep } from "k6";

import { ensureConfig, getDocuments } from "./common.js";

ensureConfig();

export const options = {
  scenarios: {
    notice_spike: {
      executor: "ramping-vus",
      stages: [
        { duration: "1m", target: 10 },
        { duration: "10s", target: 200 },
        { duration: "1m", target: 200 },
        { duration: "10s", target: 10 },
        { duration: "50s", target: 10 }
      ]
    }
  },
  thresholds: {
    "http_req_failed{endpoint:documents}": ["rate<0.05"],
    "http_req_duration{endpoint:documents}": ["p(95)<1000"]
  }
};

export default function () {
  getDocuments({ scenario: "spike" });
  sleep(1);
}
