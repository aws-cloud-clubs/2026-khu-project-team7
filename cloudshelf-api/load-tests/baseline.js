import { sleep } from "k6";

import { ensureConfig, getDocuments } from "./common.js";

ensureConfig();

export const options = {
  scenarios: {
    baseline_50_users: {
      executor: "constant-vus",
      vus: 50,
      duration: "5m"
    }
  },
  thresholds: {
    "http_req_duration{endpoint:documents}": ["avg<500"],
    "http_req_failed{endpoint:documents}": ["rate<0.01"]
  }
};

export default function () {
  getDocuments({ scenario: "baseline" });
  sleep(1);
}
