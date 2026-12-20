use super::*;

#[test]
fn translates_gemini_inline_data_image_to_openai_chat() {
    let payload = json!({
        "contents": [{
            "role": "user",
            "parts": [
                { "text": "What number?" },
                {
                    "inlineData": {
                        "mimeType": "image/png",
                        "data": "iVBORw0KGgo="
                    }
                }
            ]
        }]
    });
    let out = translate_gemini_to_openai_chat(&payload, "gemma4:latest", false);
    let parts = out["messages"][0]["content"].as_array().unwrap();
    assert_eq!(parts.len(), 2);
    assert_eq!(parts[0]["type"], "text");
    assert_eq!(parts[0]["text"], "What number?");
    assert_eq!(parts[1]["type"], "image_url");
    assert_eq!(
        parts[1]["image_url"]["url"],
        "data:image/png;base64,iVBORw0KGgo="
    );
}
