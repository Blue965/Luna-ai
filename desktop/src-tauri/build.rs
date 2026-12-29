fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "app_info",
                "open_external_url",
                "studio_probe",
                "studio_call_tool",
                "blender_probe",
                "blender_call_tool",
            ]),
        ),
    )
    .expect("Échec du build Tauri");
}
