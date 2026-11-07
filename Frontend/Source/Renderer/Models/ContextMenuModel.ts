import type { Component } from 'vue'

export interface ContextMenuEntry {
  label?: string
  icon?: Component
  disabled?: boolean
  danger?: boolean
  separator?: boolean
  command?: () => void
}
