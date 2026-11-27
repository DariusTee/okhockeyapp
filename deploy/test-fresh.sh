#!/usr/bin/env bash
# Run only on a disposable GitHub-hosted Ubuntu runner. Keep all host changes inside a guest.
set -Eeuo pipefail
work=$(mktemp -d)
guest_pid=''
cleanup() {
  if [[ -n $guest_pid ]]; then kill "$guest_pid" 2>/dev/null || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cd "$work"
base=https://cloud-images.ubuntu.com/noble/current
image=noble-server-cloudimg-amd64.img
curl -fsSLO --retry 3 "$base/$image"
curl -fsSL --retry 3 "$base/SHA256SUMS" | awk -v n="$image" '$2==n || $2=="*"n' > sums
sha256sum -c sums
qemu-img resize "$image" 14G
ssh-keygen -q -t ed25519 -N '' -f key
cat > user-data <<EOF
#cloud-config
users:
  - name: ubuntu
    groups: [sudo]
    sudo: 'ALL=(ALL) NOPASSWD:ALL'
    shell: /bin/bash
    ssh_authorized_keys:
      - $(cat key.pub)
EOF
echo 'instance-id: okhockey-fresh' > meta-data
cloud-localds seed.img user-data meta-data
accel=tcg
if [[ -r /dev/kvm && -w /dev/kvm ]]; then accel=kvm; fi
qemu-system-x86_64 -accel "$accel" -m 2800 -smp 2 -display none -serial file:boot.log \
  -drive "file=$image,format=qcow2,if=virtio" -drive file=seed.img,format=raw,if=virtio \
  -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:22222-:22 &
guest_pid=$!
ssh_opts=(-i key -o BatchMode=yes -o ConnectTimeout=4 -o UserKnownHostsFile="$work/known" -o StrictHostKeyChecking=accept-new)
guest() { ssh "${ssh_opts[@]}" -p 22222 ubuntu@127.0.0.1 "$@"; }
await_guest() {
  for _ in {1..120}; do if guest true 2>/dev/null; then return; fi; sleep 3; done
  tail -50 boot.log; return 1
}
await_guest
guest 'cloud-init status --wait && ! command -v docker && test ! -e /etc/okhockey'
scp -r "${ssh_opts[@]}" -P 22222 "$GITHUB_WORKSPACE/deploy/vps" ubuntu@127.0.0.1:~/vps
guest "sudo install -d -m 0700 /etc/okhockey && sed -e 's/api.okhockey.de/okhockey.test/' -e 's/^CADDY_TLS_POLICY=.*/CADDY_TLS_POLICY=\"tls internal\"/' ~/vps/network.env | sudo tee /etc/okhockey/network.env >/dev/null"
guest 'sudo bash ~/vps/install.sh'
guest 'sudo okhockeyctl ready && sudo okhockeyctl monitor && sudo ufw status | grep -q "Status: active"'
guest 'sudo okhockeyctl backup restore /root/probe.sqlite && sudo sqlite3 /root/probe.sqlite "PRAGMA integrity_check" | grep -qx ok'
guest 'sudo okhockeyctl export /root/full.sqlite && sudo okhockeyctl import /root/full.sqlite'
before=$(guest 'cat /proc/sys/kernel/random/boot_id')
guest 'sudo systemctl reboot' || true
for _ in {1..120}; do
  after=$(guest 'cat /proc/sys/kernel/random/boot_id' 2>/dev/null || true)
  if [[ -n $after && $after != "$before" ]]; then break; fi
  sleep 3
done
[[ -n $after && $after != "$before" ]]
guest 'sudo systemctl start okhockey.service && sudo okhockeyctl monitor && systemctl is-active okhockey-{backup,update,monitor}.timer'
