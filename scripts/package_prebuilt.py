"""用预编译 Sidecar 构建 .dbxp（官方 CLI 的 package 只接受 rust/go 源码编译）。

产物结构与 dbx-plugin-packager 完全一致：
- 所有包内文件 + checksums.json（sha256）打进 ZIP（deflate）
- 生成同名 .artifact.json（target/sha256/size/url）
- 包内 manifest.json 的 executable 会改写为当前平台的二进制相对路径
  （dbx manifest schema 只允许单一 executable 路径，所以每个平台一个 dbxp 包，
  由 CI matrix 分别在本平台构建）

用法：
  python scripts/package_prebuilt.py [target]
  target 缺省时按本机平台自动检测：windows-x64 / darwin-arm64 / darwin-x64 / linux-x64
"""

import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
VERSION = MANIFEST["version"]
STAGE = ROOT / "backend" / ".stage-package"

# 架构映射：bun 产物按 <os>-<arch> 目录存放
def detect_target() -> str:
    system = platform.system().lower()
    if system == "windows":
        target_os = "windows"
    elif system == "darwin":
        target_os = "darwin"
    elif system == "linux":
        target_os = "linux"
    else:
        raise SystemExit(f"不支持的本机平台：{system}（请在目标平台构建）")
    machine = platform.machine().lower()
    if machine in ("arm64", "aarch64"):
        arch = "arm64"
    elif machine in ("x86_64", "amd64"):
        arch = "x64"
    else:
        raise SystemExit(f"不支持的本机架构：{machine}（需 x64/arm64）")
    return f"{target_os}-{arch}"

BACKEND_ENTRY = ROOT / "backend" / "index.js"
PLUGIN_ID = "com.dnl.dbx-chart-board"
PLUGIN_VERSION_PATTERN = re.compile(r'^const PLUGIN_VERSION = "([^"]+)";', re.MULTILINE)


def verify_backend_version() -> None:
    """backend/index.js 的 PLUGIN_VERSION 是编译期常量，必须与 manifest 同版本（宿主握手会比对两者）。"""
    match = PLUGIN_VERSION_PATTERN.search(BACKEND_ENTRY.read_text(encoding="utf-8"))
    if not match:
        raise SystemExit(f"未在 {BACKEND_ENTRY} 找到 PLUGIN_VERSION 常量声明")
    if match.group(1) != VERSION:
        raise SystemExit(
            f"版本不一致：backend/index.js PLUGIN_VERSION={match.group(1)}，"
            f"manifest.json version={VERSION}；同步两处后再打包"
        )


def verify_sidecar_identity(exe: Path) -> None:
    """对待打包的 Sidecar 做 plugin/initialize 握手：宿主同样比对该版本，旧二进制会被拒绝加载。"""
    request = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "plugin/initialize",
            "params": {"plugin": {"id": PLUGIN_ID}},
        }
    ) + "\n"
    try:
        result = subprocess.run(
            [str(exe)], input=request, capture_output=True, text=True, encoding="utf-8", timeout=30
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise SystemExit(f"无法运行 Sidecar 校验身份：{exe}（{exc}）") from exc
    first_line = result.stdout.strip().splitlines()[0] if result.stdout.strip() else ""
    try:
        actual = json.loads(first_line)["result"]["plugin"]["version"]
    except (ValueError, KeyError, IndexError, TypeError):
        raise SystemExit(
            f"Sidecar 未返回 plugin/initialize 结果：{exe}"
            f"（stdout={result.stdout[:200]!r}，stderr={result.stderr[:200]!r}）"
        )
    if actual != VERSION:
        raise SystemExit(
            f"Sidecar 上报版本 {actual} 与 manifest {VERSION} 不一致：{exe}；"
            "先用 bun --compile 重新编译 Sidecar 再打包"
        )

def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else detect_target()
    if not target.startswith(("windows-", "darwin-", "linux-")):
        raise SystemExit(f"非法 target：{target}（期望 <os>-<arch>，如 darwin-arm64）")
    binary = "dbx-chart-board-backend.exe" if target.startswith("windows-") else "dbx-chart-board-backend"
    exe_source = ROOT / "backend" / "bin" / target / binary
    if not exe_source.is_file():
        raise SystemExit(f"缺少预编译 Sidecar：{exe_source}（先跑 scripts/build_sidecar.* 或 bun --compile）")

    verify_backend_version()
    verify_sidecar_identity(exe_source)

    package_name = f"com.dnl.dbx-chart-board-{VERSION}-{target}.dbxp"
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    # 包内 manifest 改写为当前平台可执行路径（仓库根 manifest 保持不变）
    manifest = dict(MANIFEST)
    manifest["entrypoints"] = {
        "backend": {"executable": f"bin/{target}/{binary}"},
        "ui": {"root": "ui", "entry": "ui/index.html"},
    }
    (STAGE / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    for directory in ("assets", "ui"):
        shutil.copytree(ROOT / directory, STAGE / directory)
    exe_target = STAGE / "bin" / target / binary
    exe_target.parent.mkdir(parents=True)
    shutil.copy2(exe_source, exe_target)

    files = sorted(
        (p for p in STAGE.rglob("*") if p.is_file()),
        key=lambda p: p.relative_to(STAGE).as_posix(),
    )
    checksums = {
        "algorithm": "sha256",
        "files": {p.relative_to(STAGE).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files},
    }
    (STAGE / "checksums.json").write_text(
        json.dumps(checksums, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    DIST.mkdir(exist_ok=True)
    package = DIST / package_name
    if package.exists():
        package.unlink()
    with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in files:
            info = zipfile.ZipInfo(path.relative_to(STAGE).as_posix())
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o755 if path.name == binary else 0o644) << 16
            archive.writestr(info, path.read_bytes())
        info = zipfile.ZipInfo("checksums.json")
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        archive.writestr(info, (STAGE / "checksums.json").read_bytes())

    sha = hashlib.sha256(package.read_bytes()).hexdigest()
    artifact = {
        "target": target,
        "url": package_name,
        "sha256": sha,
        "size": package.stat().st_size,
    }
    (DIST / package_name.replace(".dbxp", ".artifact.json")).write_text(
        json.dumps(artifact, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    shutil.rmtree(STAGE)
    print(f"已生成：{package}（{artifact['size'] / 1024 / 1024:.1f} MB, sha256={sha[:16]}…）")
    # CI 用：把候选项更新到 release-candidates.json（只保留当前版本，避免旧版本残留）
    if os.environ.get("DBX_PLUGIN_CI") == "1":
        rc_path = ROOT / "release-candidates.json"
        rc = json.loads(rc_path.read_text(encoding="utf-8")) if rc_path.exists() else {"candidates": []}
        prefix = f"com.dnl.dbx-chart-board-{VERSION}-"
        rc["candidates"] = [
            c for c in rc["candidates"]
            if c.get("target") != target and str(c.get("file", "")).startswith(prefix)
        ]
        rc["candidates"].append({"target": target, "file": package_name, "sha256": sha, "size": artifact["size"]})
        rc["candidates"].sort(key=lambda c: c["target"])
        rc_path.write_text(json.dumps(rc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已更新 {rc_path.name}")


if __name__ == "__main__":
    main()
