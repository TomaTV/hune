//! Embeds `hune.exe.manifest` in the Windows executable.

fn main() {
    println!("cargo:rerun-if-changed=hune.exe.manifest");
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        return;
    }
    let manifest = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("hune.exe.manifest");
    println!("cargo:rustc-link-arg-bin=hune=/MANIFEST:EMBED");
    // No quotes around the path: rustc already quotes an argument with spaces,
    // and added quotes reach mt.exe literally (checked with a path with spaces).
    println!(
        "cargo:rustc-link-arg-bin=hune=/MANIFESTINPUT:{}",
        manifest.display()
    );
}
