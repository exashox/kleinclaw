import { realpathSync } from "node:fs";
import os from "node:os";

// Long, real temp path. On Windows os.tmpdir() can be an 8.3 short path
// (C:\Users\ABCDEF~1\...), while realpath() in the code returns the long one.
export const TMP_ROOT = realpathSync.native(os.tmpdir());
