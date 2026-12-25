import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  InputLabel,
  MenuItem,
  Popover,
  Radio,
  RadioGroup,
  Select,
  Slider,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useId, useState } from 'react';
import type { Kit } from './kit';

export const mui: Kit = {
  Button({ children, kind, type = 'button', onClick }) {
    return (
      <Button
        type={type}
        variant={kind === 'primary' || kind === 'danger' ? 'contained' : 'text'}
        color={kind === 'danger' ? 'error' : 'primary'}
        onClick={onClick}
      >
        {children}
      </Button>
    );
  },

  TextField({ onChange, ...field }) {
    const limits = field.type === 'number' ? { min: 0.01, max: 1_000_000, step: 0.01 } : {};
    return (
      <TextField
        size="small"
        onChange={(event) => onChange?.(event.target.value)}
        slotProps={{ htmlInput: limits }}
        {...field}
      />
    );
  },

  TextArea({ label, name }) {
    return <TextField label={label} name={name} multiline minRows={2} />;
  },

  Select({ label, options, placeholder, defaultValue = '', onChange, ...select }) {
    const id = useId();
    return (
      <FormControl size="small" sx={{ minWidth: 150 }}>
        <InputLabel id={id} shrink>
          {label}
        </InputLabel>
        <Select
          labelId={id}
          label={label}
          notched
          displayEmpty
          defaultValue={defaultValue}
          renderValue={(value) => value || placeholder}
          onChange={(event) => onChange?.(event.target.value)}
          {...select}
        >
          {options.map((option) => (
            <MenuItem key={option} value={option}>
              {option}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    );
  },

  Checkbox({ label, onChange, ...checkbox }) {
    return (
      <FormControlLabel
        label={label}
        control={<Checkbox onChange={(_, checked) => onChange?.(checked)} {...checkbox} />}
      />
    );
  },

  Switch({ label, checked, onChange }) {
    return (
      <FormControlLabel
        label={label}
        control={<Switch checked={checked} onChange={(_, next) => onChange(next)} />}
      />
    );
  },

  Slider({ label, value, max, step, onChange }) {
    const id = useId();
    return (
      <div>
        <Typography id={id}>{label}</Typography>
        <Slider
          aria-labelledby={id}
          value={value}
          max={max}
          step={step}
          onChange={(_, next) => onChange(Number(next))}
        />
      </div>
    );
  },

  Radios({ label, options, ...group }) {
    const id = useId();
    return (
      <FormControl>
        <FormLabel id={id}>{label}</FormLabel>
        <RadioGroup row aria-labelledby={id} {...group}>
          {options.map((option) => (
            <FormControlLabel key={option.value} control={<Radio />} {...option} />
          ))}
        </RadioGroup>
      </FormControl>
    );
  },

  Popover({ button, title, children }) {
    const [anchor, setAnchor] = useState<HTMLElement>();
    return (
      <>
        <Button onClick={(event) => setAnchor(event.currentTarget)}>{button}</Button>
        <Popover
          open={anchor !== undefined}
          anchorEl={anchor}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          onClose={() => setAnchor(undefined)}
          slotProps={{ paper: { sx: { padding: 3 } } }}
        >
          <Typography variant="h6" component="h2">
            {title}
          </Typography>
          {children}
        </Popover>
      </>
    );
  },

  Dialog({ title, description, children, onClose }) {
    const id = useId();
    return (
      <Dialog open onClose={onClose} aria-labelledby={id} fullWidth maxWidth="xs">
        <DialogTitle id={id}>{title}</DialogTitle>
        <DialogContent>
          {description && <DialogContentText sx={{ mb: 2 }}>{description}</DialogContentText>}
          <div style={{ paddingTop: 6 }}>{children}</div>
        </DialogContent>
      </Dialog>
    );
  },

  Confirm({ title, text, action, onConfirm, onCancel }) {
    const id = useId();
    return (
      <Dialog open role="alertdialog" aria-labelledby={id} aria-describedby={`${id}-text`}>
        <DialogTitle id={id}>{title}</DialogTitle>
        <DialogContent>
          <DialogContentText id={`${id}-text`}>{text}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="contained" onClick={onConfirm}>
            {action}
          </Button>
        </DialogActions>
      </Dialog>
    );
  },
};
