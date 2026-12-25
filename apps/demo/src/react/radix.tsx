import './parts.css';
import {
  AlertDialog,
  Checkbox,
  Dialog,
  Label,
  Popover,
  RadioGroup,
  Select,
  Slider,
  Switch,
} from 'radix-ui';
import { useId } from 'react';
import type { Kit } from './kit';

export const radix: Kit = {
  Button({ children, kind, type = 'button', onClick }) {
    return (
      <button type={type} className={kind} onClick={onClick}>
        {children}
      </button>
    );
  },

  TextField({ label, onChange, ...input }) {
    const id = useId();
    const limits = input.type === 'number' && { min: 0.01, max: 1_000_000, step: 0.01 };
    return (
      <div className="field">
        <Label.Root htmlFor={id}>{label}</Label.Root>
        <input
          id={id}
          onChange={(event) => onChange?.(event.target.value)}
          {...input}
          {...limits}
        />
      </div>
    );
  },

  TextArea({ label, name }) {
    const id = useId();
    return (
      <div className="field">
        <Label.Root htmlFor={id}>{label}</Label.Root>
        <textarea id={id} name={name} rows={2} />
      </div>
    );
  },

  Select({ label, options, placeholder, onChange, ...select }) {
    const id = useId();
    return (
      <div className="field">
        <Label.Root htmlFor={id}>{label}</Label.Root>
        <Select.Root onValueChange={onChange} {...select}>
          <Select.Trigger id={id} className="select">
            <Select.Value placeholder={placeholder} />
            <Select.Icon />
          </Select.Trigger>
          <Select.Portal>
            <Select.Content className="menu" position="popper">
              <Select.Viewport>
                {options.map((option) => (
                  <Select.Item key={option} value={option} className="option">
                    <Select.ItemText>{option}</Select.ItemText>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
      </div>
    );
  },

  Checkbox({ label, onChange, ...checkbox }) {
    const id = useId();
    return (
      <div className="check">
        <Checkbox.Root
          id={id}
          className="box"
          onCheckedChange={(checked) => onChange?.(checked === true)}
          {...checkbox}
        >
          <Checkbox.Indicator>✓</Checkbox.Indicator>
        </Checkbox.Root>
        <Label.Root htmlFor={id}>{label}</Label.Root>
      </div>
    );
  },

  Switch({ label, checked, onChange }) {
    const id = useId();
    return (
      <div className="check">
        <Switch.Root id={id} className="switch" checked={checked} onCheckedChange={onChange}>
          <Switch.Thumb className="switch-thumb" />
        </Switch.Root>
        <Label.Root htmlFor={id}>{label}</Label.Root>
      </div>
    );
  },

  Slider({ label, value, max, step, onChange }) {
    return (
      <div className="field">
        <span>{label}</span>
        <Slider.Root
          className="slider"
          value={[value]}
          max={max}
          step={step}
          onValueChange={([next]) => onChange(next ?? value)}
        >
          <Slider.Track className="slider-track">
            <Slider.Range className="slider-range" />
          </Slider.Track>
          <Slider.Thumb className="slider-thumb" aria-label={label} />
        </Slider.Root>
      </div>
    );
  },

  Radios({ label, options, ...group }) {
    const id = useId();
    return (
      <div className="field">
        <span id={id}>{label}</span>
        <RadioGroup.Root className="row radios" aria-labelledby={id} {...group}>
          {options.map((option) => (
            <div className="check" key={option.value}>
              <RadioGroup.Item
                id={`${id}-${option.value}`}
                value={option.value}
                className="box round"
              >
                <RadioGroup.Indicator>●</RadioGroup.Indicator>
              </RadioGroup.Item>
              <Label.Root htmlFor={`${id}-${option.value}`}>{option.label}</Label.Root>
            </div>
          ))}
        </RadioGroup.Root>
      </div>
    );
  },

  Popover({ button, title, children }) {
    return (
      <Popover.Root>
        <Popover.Trigger className="ghost">{button}</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="popup" align="end" sideOffset={8}>
            <h2>{title}</h2>
            {children}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  },

  Dialog({ title, description, children, onClose }) {
    return (
      <Dialog.Root open onOpenChange={onClose}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className="popup modal stack"
            {...(!description && { 'aria-describedby': undefined })}
          >
            <Dialog.Title>{title}</Dialog.Title>
            {description && (
              <Dialog.Description className="muted">{description}</Dialog.Description>
            )}
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  },

  Confirm({ title, text, action, onConfirm, onCancel }) {
    return (
      <AlertDialog.Root open onOpenChange={(open) => !open && onCancel()}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="overlay" />
          <AlertDialog.Content className="popup modal stack">
            <AlertDialog.Title>{title}</AlertDialog.Title>
            <AlertDialog.Description>{text}</AlertDialog.Description>
            <div className="actions">
              <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
              <AlertDialog.Action className="primary" onClick={onConfirm}>
                {action}
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    );
  },
};
