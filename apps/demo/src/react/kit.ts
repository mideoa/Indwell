import type { ReactNode } from 'react';

/** The parts each component library provides, so every React version of the demo is the same app. */
export interface Kit {
  Button(props: {
    children: ReactNode;
    kind?: 'primary' | 'danger' | 'ghost';
    type?: 'button' | 'submit';
    /** What to ask the user before a model uses it. */
    'data-indwell-confirm'?: string;
    onClick?: () => void;
  }): ReactNode;
  TextField(props: {
    label: string;
    name: string;
    type?: 'text' | 'search' | 'number' | 'password';
    defaultValue?: string;
    required?: boolean;
    autoComplete?: string;
    onChange?: (value: string) => void;
  }): ReactNode;
  TextArea(props: { label: string; name: string }): ReactNode;
  Select(props: {
    label: string;
    name: string;
    options: readonly string[];
    defaultValue?: string;
    placeholder?: string;
    required?: boolean;
    onChange?: (value: string) => void;
  }): ReactNode;
  Checkbox(props: {
    label: string;
    name?: string;
    checked?: boolean;
    defaultChecked?: boolean;
    onChange?: (checked: boolean) => void;
  }): ReactNode;
  Switch(props: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
  }): ReactNode;
  Slider(props: {
    label: string;
    value: number;
    max: number;
    step: number;
    onChange: (value: number) => void;
  }): ReactNode;
  Radios(props: {
    label: string;
    name: string;
    options: ReadonlyArray<{ value: string; label: string }>;
    defaultValue: string;
  }): ReactNode;
  Popover(props: { button: string; title: string; children: ReactNode }): ReactNode;
  Dialog(props: {
    title: string;
    description?: string;
    children: ReactNode;
    onClose: () => void;
  }): ReactNode;
  /** Asks before something that matters. It can only be closed by choosing. */
  Confirm(props: {
    title: string;
    text: string;
    action: string;
    onConfirm: () => void;
    onCancel: () => void;
  }): ReactNode;
}
