#!/usr/bin/env bash
set -uo pipefail

ready_pods=$(kubectl -n thesis get pods -l app=probe-service \
  -o jsonpath='{range .items[*]}{.status.conditions[?(@.type=="Ready")].status}{"\n"}{end}' | grep -c '^True$')

if ! queues=$(kubectl -n platform exec deploy/rabbitmq -- rabbitmqctl list_queues -q --no-table-headers name consumers); then
  echo "rabbitmq could not be asked for its queues" >&2
  exit 1
fi

bus_queues=$(printf '%s\n' "$queues" | awk -F'\t' '$1 ~ /^springCloudBus\./ && $2 > 0' | wc -l | tr -d ' ')
needed=$((ready_pods + 1))

echo "bus queues with a consumer: $bus_queues, needed: $needed (ready probe pods: $ready_pods, plus Config Server)"
if [ "$bus_queues" -ge "$needed" ]; then
  exit 0
fi
exit 1
