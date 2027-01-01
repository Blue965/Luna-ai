//! Capture d'écran locale Windows (GDI) encodée en PNG/data URL.
//!
//! Trois cibles : la fenêtre de jeu Roblox (`jeu`, repli sur la fenêtre au
//! premier plan), la fenêtre Roblox Studio (`studio`) ou l'écran principal
//! (`ecran`). L'image est réduite à 1400 px de large maximum pour rester
//! légère quand elle est renvoyée au serveur puis au modèle.

use base64::Engine;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub mime_type: String,
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub source: String,
}

const MAX_DIMENSION: i32 = 1400;

/// Vérifie la cible demandée ; toute valeur inconnue retombe sur « jeu ».
pub fn normalize_target(value: Option<&str>) -> &'static str {
    match value.map(|cible| cible.trim().to_ascii_lowercase()).as_deref() {
        Some("studio") => "studio",
        Some("ecran") => "ecran",
        _ => "jeu",
    }
}

pub fn capture(cible: Option<&str>) -> Result<CaptureResult, String> {
    let target = normalize_target(cible);
    #[cfg(windows)]
    {
        windows_capture(target)
    }
    #[cfg(not(windows))]
    {
        let _ = target;
        Err("La capture d'écran n'est prise en charge que sous Windows.".into())
    }
}

#[cfg(windows)]
fn windows_capture(target: &str) -> Result<CaptureResult, String> {
    use std::ffi::c_void;
    use std::sync::Once;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, HALFTONE, SRCCOPY,
    };
    use windows_sys::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows_sys::Win32::UI::HiDpi::{
        SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetForegroundWindow, GetSystemMetrics, GetWindowRect,
        GetWindowTextW, IsWindowVisible, SM_CXSCREEN, SM_CYSCREEN,
    };
    const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = 2;

    static DPI_ONCE: Once = Once::new();
    DPI_ONCE.call_once(|| unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    });

    unsafe fn window_text(hwnd: HWND) -> (String, String) {
        let mut title = [0u16; 512];
        let title_len = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
        let title = String::from_utf16_lossy(&title[..title_len.max(0) as usize]);
        let mut class = [0u16; 256];
        let class_len = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        let class = String::from_utf16_lossy(&class[..class_len.max(0) as usize]);
        (title, class)
    }

    struct EnumState {
        target: String,
        best: Option<(i32, HWND, String, String)>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> i32 {
        let state = &mut *(lparam as *mut EnumState);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return 1;
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width < 200 || height < 150 {
            return 1;
        }
        let (title, class) = window_text(hwnd);
        let haystack = format!("{} {}", title, class).to_ascii_lowercase();
        let matches = if state.target == "studio" {
            haystack.contains("roblox studio") || haystack.contains("robloxstudio")
        } else {
            (haystack.contains("roblox") && !haystack.contains("studio"))
                || (haystack.contains("robloxplayer") && !haystack.contains("studio"))
        };
        if !matches {
            return 1;
        }
        // Priorité aux fenêtres dont le titre est exactement « Roblox » ou
        // qui portent le nom du client de jeu.
        let title_lower = title.to_ascii_lowercase();
        let score = if title_lower == "roblox" || class.to_ascii_lowercase().contains("robloxplayer")
        {
            100
        } else if haystack.contains("roblox") {
            50
        } else {
            10
        } + (width * height / 100_000).min(20);
        if state.best.as_ref().map(|(s, ..)| score > *s).unwrap_or(true) {
            state.best = Some((score, hwnd, title, class));
        }
        1
    }

    unsafe {
        let source_dc = GetDC(std::ptr::null_mut());
        if source_dc.is_null() {
            return Err("Impossible d'accéder à l'écran (GetDC).".into());
        }

        struct CaptureRegion {
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            hwnd: Option<HWND>,
        }

        let region = if target == "ecran" {
            CaptureRegion {
                x: 0,
                y: 0,
                width: GetSystemMetrics(SM_CXSCREEN),
                height: GetSystemMetrics(SM_CYSCREEN),
                hwnd: None,
            }
        } else {
            let mut state = EnumState {
                target: target.to_string(),
                best: None,
            };
            EnumWindows(Some(enum_proc), &mut state as *mut EnumState as LPARAM);
            let mut chosen = state.best.map(|(_, hwnd, title, _)| (hwnd, title));
            if chosen.is_none() && target == "jeu" {
                let foreground = GetForegroundWindow();
                if !foreground.is_null() {
                    chosen = Some((foreground, String::from("Fenêtre au premier plan")));
                }
            }
            let Some((hwnd, _title)) = chosen else {
                ReleaseDC(std::ptr::null_mut(), source_dc);
                return Err(if target == "studio" {
                    "Fenêtre Roblox Studio introuvable. Ouvre ton projet dans Studio puis réessaie."
                        .into()
                } else {
                    "Fenêtre de jeu Roblox introuvable. Lance un playtest ou ouvre ton jeu Roblox puis réessaie."
                        .into()
                });
            };
            let mut rect: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd, &mut rect) == 0
                || rect.right - rect.left < 2
                || rect.bottom - rect.top < 2
            {
                ReleaseDC(std::ptr::null_mut(), source_dc);
                return Err("La fenêtre cible est réduite ou inaccessible.".into());
            }
            CaptureRegion {
                x: rect.left,
                y: rect.top,
                width: rect.right - rect.left,
                height: rect.bottom - rect.top,
                hwnd: Some(hwnd),
            }
        };

        if region.width < 2 || region.height < 2 {
            ReleaseDC(std::ptr::null_mut(), source_dc);
            return Err("Écran ou fenêtre cible introuvable.".into());
        }

        let result = (|| -> Result<CaptureResult, String> {
            let scale = ((region.width.max(region.height) as f64) / MAX_DIMENSION as f64).max(1.0);
            let out_w = ((region.width as f64) / scale).round().max(1.0) as i32;
            let out_h = ((region.height as f64) / scale).round().max(1.0) as i32;

            let full_dc = CreateCompatibleDC(source_dc);
            if full_dc.is_null() {
                return Err("Impossible de créer un contexte de capture (DC).".into());
            }
            let full_bitmap = CreateCompatibleBitmap(source_dc, region.width, region.height);
            if full_bitmap.is_null() {
                DeleteDC(full_dc);
                return Err("Impossible de créer le bitmap de capture.".into());
            }
            let previous = SelectObject(full_dc, full_bitmap as _);
            let mut captured = false;
            if let Some(hwnd) = region.hwnd {
                // PrintWindow capture aussi les fenêtres accélérées (Roblox).
                captured = PrintWindow(hwnd, full_dc, PW_RENDERFULLCONTENT) != 0;
            }
            if !captured {
                captured = BitBlt(
                    full_dc,
                    0,
                    0,
                    region.width,
                    region.height,
                    source_dc,
                    region.x,
                    region.y,
                    SRCCOPY | CAPTUREBLT,
                ) != 0;
            }
            if !captured {
                SelectObject(full_dc, previous);
                DeleteObject(full_bitmap as _);
                DeleteDC(full_dc);
                return Err(
                    "Windows a refusé la capture (fenêtre protégée ou inaccessible).".into(),
                );
            }

            let out_dc = CreateCompatibleDC(source_dc);
            let out_bitmap = CreateCompatibleBitmap(source_dc, out_w, out_h);
            if out_dc.is_null() || out_bitmap.is_null() {
                SelectObject(full_dc, previous);
                DeleteObject(full_bitmap as _);
                DeleteDC(full_dc);
                if !out_dc.is_null() {
                    DeleteDC(out_dc);
                }
                if !out_bitmap.is_null() {
                    DeleteObject(out_bitmap as _);
                }
                return Err("Impossible de préparer l'image de capture.".into());
            }
            let prev_out = SelectObject(out_dc, out_bitmap as _);
            SetStretchBltMode(out_dc, HALFTONE);
            let stretched = StretchBlt(
                out_dc,
                0,
                0,
                out_w,
                out_h,
                full_dc,
                0,
                0,
                region.width,
                region.height,
                SRCCOPY,
            ) != 0;
            if !stretched {
                SelectObject(out_dc, prev_out);
                DeleteObject(out_bitmap as _);
                DeleteDC(out_dc);
                SelectObject(full_dc, previous);
                DeleteObject(full_bitmap as _);
                DeleteDC(full_dc);
                return Err("Impossible de redimensionner la capture.".into());
            }

            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: out_w,
                biHeight: -out_h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            };
            let mut pixels = vec![0u8; (out_w as usize) * (out_h as usize) * 4];
            let lines = GetDIBits(
                out_dc,
                out_bitmap,
                0,
                out_h as u32,
                pixels.as_mut_ptr() as *mut c_void,
                &mut info,
                DIB_RGB_COLORS,
            );
            SelectObject(out_dc, prev_out);
            DeleteObject(out_bitmap as _);
            DeleteDC(out_dc);
            SelectObject(full_dc, previous);
            DeleteObject(full_bitmap as _);
            DeleteDC(full_dc);
            if lines <= 0 {
                return Err("Lecture des pixels de la capture impossible.".into());
            }

            let mut rgba = Vec::with_capacity(pixels.len());
            for chunk in pixels.chunks_exact(4) {
                rgba.push(chunk[2]);
                rgba.push(chunk[1]);
                rgba.push(chunk[0]);
                rgba.push(255);
            }
            let mut png_bytes: Vec<u8> = Vec::new();
            {
                let mut encoder = png::Encoder::new(&mut png_bytes, out_w as u32, out_h as u32);
                encoder.set_color(png::ColorType::Rgba);
                encoder.set_depth(png::BitDepth::Eight);
                let mut writer = encoder
                    .write_header()
                    .map_err(|error| format!("Encodage PNG impossible : {error}"))?;
                writer
                    .write_image_data(&rgba)
                    .map_err(|error| format!("Écriture PNG impossible : {error}"))?;
            }
            if png_bytes.len() > 2_500_000 {
                return Err("Capture trop lourde après compression. Réduis la fenêtre ou capture un écran.".into());
            }
            let data_url = format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&png_bytes)
            );
            let source = match target {
                "studio" => "Fenêtre Roblox Studio",
                "ecran" => "Écran principal",
                _ => "Fenêtre de jeu Roblox",
            };
            Ok(CaptureResult {
                mime_type: "image/png".into(),
                data_url,
                width: out_w as u32,
                height: out_h as u32,
                source: source.into(),
            })
        })();

        ReleaseDC(std::ptr::null_mut(), source_dc);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::normalize_target;

    #[test]
    fn target_defaults_to_game_window() {
        assert_eq!(normalize_target(None), "jeu");
        assert_eq!(normalize_target(Some("")), "jeu");
        assert_eq!(normalize_target(Some("Studio")), "studio");
        assert_eq!(normalize_target(Some("ecran")), "ecran");
        assert_eq!(normalize_target(Some("inconnu")), "jeu");
    }
}
