//! Builds the Swift part into the same binary.
use std::{env, path::Path, process::Command};

fn text(program: &str, args: &[&str]) -> String {
    let out = Command::new(program).args(args).output().unwrap_or_else(|error| panic!("{program}: {error}"));
    assert!(out.status.success(), "{program} {args:?} failed:\n{}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn main() {
    println!("cargo:rerun-if-changed=swift/Hearing.swift");
    println!("cargo:rerun-if-changed=build.rs");
    let out = env::var("OUT_DIR").unwrap();
    let arch = if env::var("CARGO_CFG_TARGET_ARCH").unwrap() == "aarch64" { "arm64" } else { "x86_64" };
    let library = Path::new(&out).join("libhearing.a");
    text("xcrun", &["swiftc", "-O", "-parse-as-library", "-emit-library", "-static", "-module-name", "Hearing",
        "-target", &format!("{arch}-apple-macos26.0"), "swift/Hearing.swift", "-o", library.to_str().unwrap()]);
    let sdk = text("xcrun", &["--sdk", "macosx", "--show-sdk-path"]);
    let swiftc = text("xcrun", &["--find", "swiftc"]);
    let toolchain = Path::new(&swiftc).parent().unwrap().parent().unwrap().join("lib/swift/macosx");
    println!("cargo:rustc-link-search=native={out}");
    println!("cargo:rustc-link-search=native={sdk}/usr/lib/swift");
    println!("cargo:rustc-link-search=native={}", toolchain.display());
    println!("cargo:rustc-link-lib=static=hearing");
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    println!("cargo:rustc-link-arg=-mmacosx-version-min=26.0");
}
