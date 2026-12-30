#!/bin/bash
# Proxmox host of replica2: create the VM for the second HOSxP replica (MariaDB 10.11, AlmaLinux 9).
# Run on the Proxmox host as root:  bash r2-host-create-vm.sh
# Sizes from this host: RAM = host RAM - HOST_RESERVE_GB (default 12; use 4 on a 16 GB host), cores = min(threads - 2, 16),
# disks on STORAGE: OS 100 GB + data DATA_GB (default min(1500, 85% of free)).
# Creates nothing if a VM named $NAME already exists. Starts the VM on the installer ISO.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root on the Proxmox host"; exit 1; }
NAME=${NAME:-HOSxP-Replica2}
STORAGE=${STORAGE:-local-lvm}
ISO=${ISO:-NAS:iso/AlmaLinux-9.7-x86_64-minimal.iso}
BRIDGE=${BRIDGE:-vmbr0}
HOST_RESERVE_GB=${HOST_RESERVE_GB:-12}
OS_GB=${OS_GB:-100}

if qm list | awk 'NR>1{print $2}' | grep -qx "$NAME"; then
  echo "VM $NAME already exists:"; qm list | awk -v n="$NAME" 'NR==1||$2==n'; exit 1
fi
ip link show "$BRIDGE" >/dev/null 2>&1 || { echo "bridge $BRIDGE not found"; ip -br link; exit 1; }
pvesm list "${ISO%%:*}" --content iso | awk '{print $1}' | grep -qx "$ISO" || { echo "ISO $ISO not found"; pvesm list "${ISO%%:*}" --content iso; exit 1; }

HOST_GB=$(free -g | awk '/^Mem:/{print $2}')
VM_GB=$(( HOST_GB - HOST_RESERVE_GB ))
MIN_VM_GB=${MIN_VM_GB:-8}
[ "$VM_GB" -ge "$MIN_VM_GB" ] || { echo "host has ${HOST_GB} GB RAM; VM would get ${VM_GB} GB (< ${MIN_VM_GB}). Try HOST_RESERVE_GB=4"; exit 1; }
[ "$VM_GB" -ge 32 ] || echo "WARNING: VM gets only ${VM_GB} GB RAM; replication works but reports on replica2 will be slow. Add RAM, then raise it with: qm set <vmid> --memory <MB>"
THREADS=$(nproc); CORES=$(( THREADS - 2 )); [ "$CORES" -le 16 ] || CORES=16; [ "$CORES" -ge 2 ] || CORES=2
FREE_GB=$(pvesm status --storage "$STORAGE" | awk 'NR==2{printf "%d", $6/1048576}')
DATA_GB=${DATA_GB:-$(( FREE_GB * 85 / 100 - OS_GB ))}
[ "$DATA_GB" -le 1500 ] || DATA_GB=1500
[ "$DATA_GB" -ge 500 ] || { echo "only ${FREE_GB} GB free on $STORAGE; need at least $(( 500 + OS_GB )) GB"; exit 1; }
VMID=${VMID:-$(pvesh get /cluster/nextid)}

echo "== creating VM $VMID $NAME: ${VM_GB} GB RAM, $CORES cores, disks ${OS_GB} + ${DATA_GB} GB on $STORAGE (free ${FREE_GB} GB)"
qm create "$VMID" --name "$NAME" --ostype l26 --memory $(( VM_GB * 1024 )) --balloon 0 \
  --cores "$CORES" --cpu host --numa 0 --scsihw virtio-scsi-single \
  --scsi0 "$STORAGE:$OS_GB,iothread=1,discard=on,ssd=1" \
  --scsi1 "$STORAGE:$DATA_GB,iothread=1,discard=on,ssd=1" \
  --net0 "virtio,bridge=$BRIDGE" --ide2 "$ISO,media=cdrom" --boot 'order=scsi0;ide2' \
  --agent enabled=1 --onboot 1
qm start "$VMID"
qm config "$VMID" | grep -E '^(name|memory|cores|scsi[01]|net0|ide2|onboot):'
echo "DONE. Open the Console of VM $VMID in the Proxmox web UI and install AlmaLinux on the ${OS_GB} GB disk only."
