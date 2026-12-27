//! Chrome / Edge Native Messaging Host for VoltDM
//! Reads 4-byte length-prefixed JSON from stdin, forwards to VoltDM desktop app (127.0.0.1:45892),
//! and writes 4-byte length-prefixed JSON responses back to stdout.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;

fn read_native_message() -> io::Result<Option<String>> {
    let mut len_buf = [0u8; 4];
    match io::stdin().read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let len = u32::from_le_bytes(len_buf) as usize;
    let mut msg_buf = vec![0u8; len];
    io::stdin().read_exact(&mut msg_buf)?;
    Ok(Some(String::from_utf8_lossy(&msg_buf).to_string()))
}

fn write_native_message(msg: &str) -> io::Result<()> {
    let bytes = msg.as_bytes();
    let len = (bytes.len() as u32).to_le_bytes();
    let mut stdout = io::stdout();
    stdout.write_all(&len)?;
    stdout.write_all(bytes)?;
    stdout.flush()
}

fn main() {
    while let Ok(Some(msg)) = read_native_message() {
        let response = match TcpStream::connect("127.0.0.1:45892") {
            Ok(mut stream) => {
                let _ = writeln!(stream, "{}", msg);
                let _ = stream.flush();
                let mut line = String::new();
                let mut reader = BufReader::new(stream);
                if reader.read_line(&mut line).is_ok() && !line.trim().is_empty() {
                    line.trim().to_string()
                } else {
                    "{\"status\":\"ok\"}".to_string()
                }
            }
            Err(_) => "{\"status\":\"offline\",\"error\":\"VoltDM desktop app is not running\"}".to_string(),
        };

        if write_native_message(&response).is_err() {
            break;
        }
    }
}
