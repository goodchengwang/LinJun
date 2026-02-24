const { execSync } = require("child_process");
const path = require("path");

/**
 * afterPack hook for electron-builder.
 *
 * Problem: electron-builder reuses hard links when the same source file is copied
 * to multiple destinations (e.g. tray-icon.png and desktop icon both from 32x32.png).
 * The resulting data.tar in the .deb contains hard link entries. When dpkg extracts
 * files to paths on different filesystems (e.g. /opt and /usr), link() fails with
 * EXDEV ("Invalid cross-device link"), making the .deb uninstallable.
 *
 * Fix: after packing but before the .deb is created, find all files with multiple
 * hard links (nlink > 1) and replace them with independent copies.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "linux") {
    return;
  }

  const appOutDir = context.appOutDir;
  console.log(`[afterPack] Dereferencing hard links in ${appOutDir}`);

  try {
    // Find files with hard link count > 1 and dereference them
    // The command:
    // 1. Finds all files with hard link count > 1
    // 2. For each file, copies it to a temporary location and back to force a new inode
    // 3. This breaks the hard link and creates an independent copy
    const findCommand = `find "${appOutDir}" -type f -links +1 -print0`;
    const filesWithHardLinks = execSync(findCommand, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });

    if (filesWithHardLinks.trim()) {
      const files = filesWithHardLinks.split('\0').filter(f => f.trim());
      console.log(`[afterPack] Found ${files.length} files with hard links, dereferencing...`);

      for (const file of files) {
        try {
          // Use cp with --reflink=never to avoid copy-on-write and --force to overwrite
          // This creates a truly independent copy with a new inode
          execSync(`cp --reflink=never --force "${file}" "${file}.tmp" && mv "${file}.tmp" "${file}"`, {
            encoding: "utf-8",
            stdio: ["pipe", "pipe", "pipe"]
          });
        } catch (err) {
          console.warn(`[afterPack] Failed to dereference ${file}: ${err.message}`);
        }
      }

      console.log("[afterPack] Hard links dereferenced successfully");
    } else {
      console.log("[afterPack] No hard links found");
    }
  } catch (error) {
    console.error(
      "[afterPack] Failed to dereference hard links:",
      error.message,
    );
    // Non-fatal: the build can continue, the .deb will just have hard links
    // which only fails on systems with /opt and /usr on different filesystems.
  }
};
