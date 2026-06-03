import { sleep } from "k6";

import { ensureConfig, getDocuments } from "./common.js";

ensureConfig();

export const options = {
  scenarios: {
    morning_after_batch: {
      executor: "ramping-vus",
      stages: [
        { duration: "1m", target: 10 },
        { duration: "2m", target: 80 },
        { duration: "2m", target: 150 },
        { duration: "1m", target: 20 }
      ]
    }
  },
  thresholds: {
    "http_req_failed{endpoint:documents}": ["rate<0.03"],
    "http_req_duration{endpoint:documents}": ["p(95)<1000"]
  }
};

export default function () {
  getDocuments({ scenario: "morning-ramp" });
  sleep(1);
}
