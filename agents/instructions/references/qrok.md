# Mobile / Public Access (`qrok`)

`qrok` is an ngrok passthrough (`qrok http 8000`, any ngrok args) that pops the public URL up as a scannable QR code in a floating tmux popup once the tunnel is live. Use it when Maarten wants to open something on his phone, or when a local app needs to be reachable for someone else.

- Run it as a background task; without a tty it prints `qrok: <url>` on stdout, so read the URL from the task output and relay it
- The tunnel is public internet exposure of a local app: start one only when asked for mobile/external access, and stop the background task when that's done
- One ngrok endpoint per account: a second tunnel fails with `ERR_NGROK_334`. Check `curl -s localhost:4040/api/tunnels` first and reuse a live one instead of fighting it
- Non-tunnel subcommands (`qrok config ...`) go straight to ngrok untouched
