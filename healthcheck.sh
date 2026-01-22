#!/bin/bash

# Health check script for consumer service
# Checks if the consumer process is still running

# Check if the process is responding
# For a consumer service, we check if the process is running
if ps aux | grep -i "node" | grep -i "dist/consumer" | grep -v grep > /dev/null; then
  exit 0
else
  exit 1
fi
