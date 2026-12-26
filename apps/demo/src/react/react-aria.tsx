import './parts.css';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  Dialog,
  DialogTrigger,
  Heading,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
  NumberField,
  Popover,
  RadioButton,
  RadioField,
  RadioGroup,
  Select,
  SelectValue,
  Slider,
  SliderFill,
  SliderThumb,
  SliderTrack,
  SwitchButton,
  SwitchField,
  TextArea,
  TextField,
} from 'react-aria-components';
import type { Kit } from './kit';

export const reactAria: Kit = {
  Button({ children, kind, type = 'button', onClick, ...props }) {
    return (
      <Button type={type} className={kind ?? ''} onPress={onClick} {...props}>
        {children}
      </Button>
    );
  },

  TextField({ label, type, required = false, defaultValue, onChange, ...field }) {
    if (type === 'number') {
      return (
        <NumberField
          className="field"
          name={field.name}
          isRequired={required}
          minValue={0.01}
          maxValue={1_000_000}
          step={0.01}
        >
          <Label>{label}</Label>
          <Input />
        </NumberField>
      );
    }
    return (
      <TextField
        className="field"
        isRequired={required}
        {...(type && { type })}
        {...(defaultValue !== undefined && { defaultValue })}
        {...(onChange && { onChange })}
        {...field}
      >
        <Label>{label}</Label>
        <Input />
      </TextField>
    );
  },

  TextArea({ label, name }) {
    return (
      <TextField className="field" name={name}>
        <Label>{label}</Label>
        <TextArea rows={2} />
      </TextField>
    );
  },

  Select({ label, name, options, placeholder, defaultValue, required = false, onChange }) {
    return (
      <Select
        className="field"
        name={name}
        isRequired={required}
        {...(placeholder && { placeholder })}
        {...(defaultValue && { defaultValue })}
        onChange={(value) => onChange?.(String(value))}
      >
        <Label>{label}</Label>
        <Button className="select">
          <SelectValue />
          <span aria-hidden="true">▼</span>
        </Button>
        <Popover className="menu">
          <ListBox>
            {options.map((option) => (
              <ListBoxItem key={option} id={option} className="option">
                {option}
              </ListBoxItem>
            ))}
          </ListBox>
        </Popover>
      </Select>
    );
  },

  Checkbox({ label, name, checked, defaultChecked, onChange }) {
    return (
      <CheckboxField
        {...(name && { name })}
        {...(checked !== undefined && { isSelected: checked })}
        {...(defaultChecked !== undefined && { defaultSelected: defaultChecked })}
        {...(onChange && { onChange })}
      >
        <CheckboxButton className="check">
          {({ isSelected }) => (
            <>
              <span className="box" aria-hidden="true">
                {isSelected && '✓'}
              </span>
              {label}
            </>
          )}
        </CheckboxButton>
      </CheckboxField>
    );
  },

  Switch({ label, checked, onChange }) {
    return (
      <SwitchField isSelected={checked} onChange={onChange}>
        <SwitchButton className="check">
          <span className="switch">
            <span className="switch-thumb" />
          </span>
          {label}
        </SwitchButton>
      </SwitchField>
    );
  },

  Slider({ label, value, max, step, onChange }) {
    return (
      <Slider className="field" value={value} maxValue={max} step={step} onChange={onChange}>
        <Label>{label}</Label>
        <div className="slider">
          <SliderTrack className="slider-track">
            <SliderFill className="slider-range" />
            <SliderThumb className="slider-thumb" />
          </SliderTrack>
        </div>
      </Slider>
    );
  },

  Radios({ label, options, ...group }) {
    return (
      <RadioGroup className="field" {...group}>
        <Label>{label}</Label>
        <div className="row radios">
          {options.map((option) => (
            <RadioField key={option.value} value={option.value}>
              <RadioButton className="check">
                {({ isSelected }) => (
                  <>
                    <span className="box round" aria-hidden="true">
                      {isSelected && '●'}
                    </span>
                    {option.label}
                  </>
                )}
              </RadioButton>
            </RadioField>
          ))}
        </div>
      </RadioGroup>
    );
  },

  Popover({ button, title, children }) {
    return (
      <DialogTrigger>
        <Button className="ghost">{button}</Button>
        <Popover className="popup" placement="bottom end">
          <Dialog>
            <Heading slot="title" level={2}>
              {title}
            </Heading>
            {children}
          </Dialog>
        </Popover>
      </DialogTrigger>
    );
  },

  Dialog({ title, description, children, onClose }) {
    return (
      <ModalOverlay className="overlay" isOpen isDismissable onOpenChange={onClose}>
        <Modal className="popup modal">
          <Dialog className="stack">
            <Heading slot="title" level={2}>
              {title}
            </Heading>
            {description && <p className="muted">{description}</p>}
            {children}
          </Dialog>
        </Modal>
      </ModalOverlay>
    );
  },

  Confirm({ title, text, action, onConfirm, onCancel }) {
    return (
      <ModalOverlay className="overlay" isOpen isKeyboardDismissDisabled>
        <Modal className="popup modal">
          <Dialog role="alertdialog" className="stack">
            <Heading slot="title" level={2}>
              {title}
            </Heading>
            <p>{text}</p>
            <div className="actions">
              <Button onPress={onCancel}>Cancel</Button>
              <Button className="primary" onPress={onConfirm}>
                {action}
              </Button>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    );
  },
};
