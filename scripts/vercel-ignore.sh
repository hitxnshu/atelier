#!/usr/bin/env bash
# Vercel's "Ignored Build Step": exit 0 skips the build, exit 1 builds. Any other code fails
# the deployment, so every uncertain case must end in exit 1.
#
# WHY compare with the last deployed commit: one push can hold several commits. Comparing
# only the last one with its parent skipped client changes made earlier in the same push.
# Vercel's clone is shallow, so that commit may be missing: then build.
prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$prev" ] || ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  echo "No previous deployed commit in this clone: building."
  exit 1
fi
if git diff --quiet "$prev" HEAD -- client shared package.json package-lock.json vercel.json scripts/vercel-ignore.sh; then
  echo "Nothing the client depends on changed since $prev: skipping."
  exit 0
fi
echo "Client changes since $prev: building."
exit 1
