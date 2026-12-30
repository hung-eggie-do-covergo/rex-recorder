//! How the words are compared, asked through the real program.
#![cfg(target_os = "macos")]
use std::process::Command;

fn ask(line: &str, heard: &str, language: &str) -> serde_json::Value {
    let out = Command::new(env!("CARGO_BIN_EXE_rex-recorder")).args(["hearing", "--", "compare", line, heard, language]).output().unwrap();
    serde_json::from_slice(&out.stdout).unwrap()
}
fn compare(line: &str, heard: &str, language: &str) -> (usize, usize) {
    let value = ask(line, heard, language);
    (value["missing"].as_array().unwrap().len(), value["extra"].as_array().unwrap().len())
}

#[test]
fn words_are_compared_as_they_are_said() {
    assert_eq!(compare("I have 21 cats, don't I?", "i have twenty-one cats don't i", "en-US"), (0, 0));
    assert_eq!(compare("In my homelab.", "In my home lab", "en-US"), (0, 0));
    assert_eq!(compare("The second line, on the 21st.", "The 2nd line on the 21st", "en-US"), (0, 0));
    assert_eq!(compare("Ehh, no.", "Uh, no no", "en-US"), (1, 2));
    assert_eq!(compare("Tôi có 21 con mèo.", "tôi có hai mươi mốt con mèo", "vi-VN"), (0, 0));
    assert_eq!(compare("三只猫", "3只猫", "zh-CN"), (0, 0));
    assert_eq!(compare("नमस्ते दुनिया", "नमस्ते दुनिया।", "hi-IN"), (0, 0));
}

#[test]
fn unclear_words_have_their_place_in_the_line() {
    assert_eq!(ask("We have 21 cats - and  no dogs.", "we have twenty two cats and no docks", "en-US")["unclear"], serde_json::json!([2, 7]));
    assert_eq!(ask("In my homelab.", "In my home lab", "en-US")["unclear"], serde_json::json!([]));
    assert_eq!(ask("三只猫", "两只猫", "zh-CN")["unclear"], serde_json::json!([]));
}
