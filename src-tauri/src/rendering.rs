//! WebKitGTK rendering defaults (Linux only), set before GTK/WebKit start.
//!
//! WebKitGTK ≥ 2.42 draws through its DMA-BUF renderer (GPU buffers shared with the UI
//! process). Two kinds of machines get it badly wrong, the "Tauri is sluggish on Linux" reports:
//!
//! - **NVIDIA's proprietary driver**: blank or flickering windows, or GL that silently falls
//!   back to Mesa's software rasteriser (llvmpipe).
//! - **No GPU render node** (`/dev/dri/renderD*`: VMs, containers, remote desktops, Xvfb):
//!   the renderer runs on llvmpipe anyway.
//!
//! On llvmpipe every new kind of drawing first compiles shaders on the CPU. Measured on the
//! dev box (NVIDIA driver, Xvfb, WebKitGTK 2.52): the first visit of Plan took 2.5 s to paint
//! (0.39 s with the renderer off) and every start reached its first page ~0.2 s later; repeat
//! visits cost about the same either way. So on those machines the app turns the renderer off —
//! WebKit then paints on the CPU (or without DMA-BUF sharing), which is the documented
//! workaround. Machines with a working Mesa GPU (Intel, AMD, nouveau) keep the default.
//!
//! A value the user set (`WEBKIT_DISABLE_DMABUF_RENDERER=0` keeps the renderer, `=1` turns
//! it off) always wins.

use std::path::Path;

const DMABUF_OFF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// Why the DMA-BUF renderer is turned off.
#[derive(Debug, PartialEq, Eq)]
pub enum Reason {
    Nvidia,
    NoRenderNode,
}

/// The pure rule: leave a user's choice alone, otherwise off for NVIDIA's driver or without
/// a GPU render node.
pub fn dmabuf_off(user_set: bool, nvidia: bool, render_node: bool) -> Option<Reason> {
    if user_set {
        None
    } else if nvidia {
        Some(Reason::Nvidia)
    } else if !render_node {
        Some(Reason::NoRenderNode)
    } else {
        None
    }
}

/// `/dev/dri` holds a `renderD*` node (a GPU Mesa/the driver can render on).
fn has_render_node(dri: &Path) -> bool {
    std::fs::read_dir(dri)
        .map(|entries| {
            entries
                .flatten()
                .any(|e| e.file_name().to_string_lossy().starts_with("renderD"))
        })
        .unwrap_or(false)
}

/// Applies the defaults. Call first thing in `run()`, before any thread starts (it sets an
/// environment variable that WebKit reads when it starts).
pub fn apply() {
    let reason = dmabuf_off(
        std::env::var_os(DMABUF_OFF).is_some(),
        Path::new("/proc/driver/nvidia/version").exists(),
        has_render_node(Path::new("/dev/dri")),
    );
    if let Some(reason) = reason {
        std::env::set_var(DMABUF_OFF, "1");
        eprintln!(
            "libe: WebKit's DMA-BUF renderer is off ({reason:?}); set {DMABUF_OFF}=0 to keep it"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn off_for_nvidia_and_without_a_gpu() {
        assert_eq!(dmabuf_off(false, true, true), Some(Reason::Nvidia));
        assert_eq!(dmabuf_off(false, false, false), Some(Reason::NoRenderNode));
        assert_eq!(dmabuf_off(false, true, false), Some(Reason::Nvidia));
    }

    #[test]
    fn a_working_gpu_keeps_the_default() {
        assert_eq!(dmabuf_off(false, false, true), None);
    }

    #[test]
    fn the_users_choice_wins() {
        assert_eq!(dmabuf_off(true, true, false), None);
    }

    #[test]
    fn render_nodes() {
        let dir = std::env::temp_dir().join(format!("libe-dri-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!has_render_node(&dir));
        std::fs::write(dir.join("card0"), "").unwrap();
        assert!(!has_render_node(&dir));
        std::fs::write(dir.join("renderD128"), "").unwrap();
        assert!(has_render_node(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!has_render_node(&dir));
    }
}
