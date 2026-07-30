#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target_root="${CARGO_TARGET_DIR:-${project_root}/src-tauri/target}"
dist_root="${project_root}/dist"
portable_dir="${dist_root}/macos-arm64-portable"
archive_path="${dist_root}/cfa-tool-macos-arm64-portable.zip"
checksums_path="${dist_root}/SHA256SUMS"
readme_source="${project_root}/scripts/macos-portable-README.txt"

for command in ditto file lipo shasum; do
  command -v "${command}" >/dev/null 2>&1 || {
    echo "Required command not found: ${command}" >&2
    exit 1
  }
done

app_list="$(mktemp)"
trap 'rm -f "${app_list}"' EXIT
find "${target_root}" -type d -path '*/release/bundle/macos/CFA Tool.app' -print > "${app_list}"
app_count="$(wc -l < "${app_list}" | tr -d ' ')"
if [[ "${app_count}" != "1" ]]; then
  echo "Expected exactly one release CFA Tool.app under ${target_root}; found ${app_count}." >&2
  sed 's/^/  /' "${app_list}" >&2
  exit 1
fi

app_source="$(sed -n '1p' "${app_list}")"
app_executable="${app_source}/Contents/MacOS/cfa-tool"
if [[ ! -x "${app_executable}" ]]; then
  echo "App executable is missing or not executable: ${app_executable}" >&2
  exit 1
fi

file_output="$(file "${app_executable}")"
architectures="$(lipo -archs "${app_executable}")"
if [[ "${architectures}" != "arm64" ]] || [[ "${file_output}" != *arm64* ]]; then
  echo "Expected a single-architecture arm64 application." >&2
  echo "file: ${file_output}" >&2
  echo "lipo: ${architectures}" >&2
  exit 1
fi

rm -rf "${portable_dir}"
rm -f "${archive_path}" "${checksums_path}"
mkdir -p "${portable_dir}/data"
ditto "${app_source}" "${portable_dir}/CFA Tool.app"
printf '%s\n' 'CFA Tool portable data mode' > "${portable_dir}/portable.flag"
ditto "${readme_source}" "${portable_dir}/README.txt"

packaged_executable="${portable_dir}/CFA Tool.app/Contents/MacOS/cfa-tool"
packaged_file_output="$(file "${packaged_executable}")"
packaged_architectures="$(lipo -archs "${packaged_executable}")"
if [[ "${packaged_architectures}" != "arm64" ]] || [[ "${packaged_file_output}" != *arm64* ]]; then
  echo "Packaged application failed the arm64 verification." >&2
  echo "file: ${packaged_file_output}" >&2
  echo "lipo: ${packaged_architectures}" >&2
  exit 1
fi

(
  cd "${portable_dir}"
  shasum -a 256 \
    'CFA Tool.app/Contents/MacOS/cfa-tool' \
    portable.flag \
    README.txt > SHA256SUMS
)

(
  cd "${dist_root}"
  ditto -c -k --sequesterRsrc --keepParent \
    "$(basename "${portable_dir}")" \
    "$(basename "${archive_path}")"
  shasum -a 256 "$(basename "${archive_path}")" > "$(basename "${checksums_path}")"
)

echo "Packaged ${archive_path}"
echo "Architecture: ${architectures}"
echo "Checksum: ${checksums_path}"
