use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use hkdf::Hkdf;
use rand::RngCore;
use sha2::Sha256;
use std::env;
use std::fs;
use std::process;

const MAGIC: &[u8; 4] = b"DENC";
const SALT_LEN: usize = 16;
const IV_LEN: usize = 12;
const INFO: &[u8] = b"drive-cloud-storage-v1";

fn derive_key(passphrase: &str, salt: &[u8]) -> [u8; 32] {
    let hk = Hkdf::<Sha256>::new(Some(salt), passphrase.as_bytes());
    let mut okm = [0u8; 32];
    hk.expand(INFO, &mut okm)
        .expect("32 bytes is a valid HKDF-SHA256 output length");
    okm
}

fn encrypt_bytes(plain: &[u8], passphrase: &str) -> Result<Vec<u8>, String> {
    let mut salt = [0u8; SALT_LEN];
    let mut iv = [0u8; IV_LEN];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut iv);

    let key_bytes = derive_key(passphrase, &salt);
    let cipher = Aes256Gcm::new_from_slice(&key_bytes).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(&iv);
    let ciphertext = cipher
        .encrypt(nonce, plain)
        .map_err(|e| format!("Encryption failed: {e}"))?;

    let mut out = Vec::with_capacity(MAGIC.len() + SALT_LEN + IV_LEN + ciphertext.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&salt);
    out.extend_from_slice(&iv);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

fn decrypt_bytes(payload: &[u8], passphrase: &str) -> Result<Vec<u8>, String> {
    let min_len = MAGIC.len() + SALT_LEN + IV_LEN + 16;
    if payload.len() < min_len || &payload[0..4] != MAGIC {
        return Err("Invalid encrypted file format (expected DENC header).".to_string());
    }

    let salt = &payload[4..4 + SALT_LEN];
    let iv = &payload[4 + SALT_LEN..4 + SALT_LEN + IV_LEN];
    let ciphertext = &payload[4 + SALT_LEN + IV_LEN..];

    let key_bytes = derive_key(passphrase, salt);
    let cipher = Aes256Gcm::new_from_slice(&key_bytes).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(iv);
    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| "Decryption failed: incorrect passphrase or corrupted file.".to_string())
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 5 {
        eprintln!("Usage: denc <encrypt|decrypt> <input_path> <output_path> <passphrase>");
        process::exit(1);
    }

    let mode = args[1].as_str();
    let input_path = &args[2];
    let output_path = &args[3];
    let passphrase = &args[4];

    let data = match fs::read(input_path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Failed to read {input_path}: {e}");
            process::exit(1);
        }
    };

    let result = match mode {
        "encrypt" => encrypt_bytes(&data, passphrase),
        "decrypt" => decrypt_bytes(&data, passphrase),
        other => Err(format!("Unknown mode '{other}' (expected encrypt or decrypt)")),
    };

    match result {
        Ok(out) => {
            if let Err(e) = fs::write(output_path, &out) {
                eprintln!("Failed to write {output_path}: {e}");
                process::exit(1);
            }
        }
        Err(e) => {
            eprintln!("{e}");
            process::exit(1);
        }
    }
}
