import { AlertCircle, CheckCircle2, Clock } from "lucide-react";

import { type FolderDocument } from "../lib/cloudshelf-ui";

type StatusIconProps = {
  size?: number;
  status: FolderDocument["status"];
};

export function StatusIcon({ size = 14, status }: StatusIconProps) {
  if (status === "ready") {
    return <CheckCircle2 className="ready-icon" size={size} aria-hidden="true" />;
  }

  if (status === "failed") {
    return <AlertCircle className="failed-icon" size={size} aria-hidden="true" />;
  }

  return <Clock className="indexing-icon" size={size} aria-hidden="true" />;
}
