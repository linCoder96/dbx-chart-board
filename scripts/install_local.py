"""本地开发用：把 dist/ 下的 .dbxp 解包到 DBX 插件注册表（等价于插件中心安装）。

仅用于自签名开发包调试；不会改动任何业务数据。
"""

import hashlib
import os
import json
import platform
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

PLUGIN_ID = "com.dnl.dbx-chart-board"


def _default_dbx_home() -> Path:
    if os.name == "nt":
        return Path.home() / "AppData" / "Roaming" / "com.dbx.app"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "com.dbx.app"
    return Path.home() / ".config" / "com.dbx.app"


DBX_HOME = Path(os.environ.get("DBX_HOME", str(_default_dbx_home())))
ROOT = Path(__file__).resolve().parent.parent
PACKAGE = ROOT / "dist"  # 安装 dist/ 下最新的 .dbxp（版本号随发版变化）
PLUGIN_HOME = DBX_HOME / "plugins" / PLUGIN_ID


def _local_target() -> str:
    if os.name == "nt":
        return "windows-x64"
    if sys.platform == "darwin":
        return "darwin-arm64" if platform.machine() == "arm64" else "darwin-x64"
    return "linux-x64"


def main() -> None:
    packages = sorted(PACKAGE.glob("*.dbxp"))
    if not packages:
        raise SystemExit("dist/ 下没有 .dbxp 包：请先执行 python scripts/package_prebuilt.py")
    # 多平台包并存时优先选本机平台的
    target = _local_target()
    local = [p for p in packages if target in p.name]
    package_path = (local or packages)[-1]
    with zipfile.ZipFile(package_path) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        version = manifest["version"]
        target = PLUGIN_HOME / "versions" / version
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        archive.extractall(target)

    activations = PLUGIN_HOME / "activations"
    activations.mkdir(exist_ok=True)
    old = sorted(activations.glob("*.json"))
    sequence = 1
    provenance = {"publisher": "dnl", "source": "file"}
    if old:
        previous = json.loads(old[-1].read_text(encoding="utf-8"))
        sequence = int(previous.get("sequence", 0)) + 1
        # 不继承上一版 provenance：商店签名包会带来 marketplace 标记，
        # 宿主按签名校验本地拼装包（无 signature.json）时会拒绝加载
        old[-1].unlink()

    record = {
        "sequence": sequence,
        "version": version,
        "packageSha256": hashlib.sha256(package_path.read_bytes()).hexdigest(),
        "activatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "provenance": provenance,
    }
    new_file = activations / f"{sequence:020d}-local-dev.json"
    new_file.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已安装 {PLUGIN_ID}@{version} → {target}")
    print(f"来源包：{package_path.name}")


if __name__ == "__main__":
    main()
