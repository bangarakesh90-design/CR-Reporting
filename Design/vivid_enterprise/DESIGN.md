---
name: Vivid Enterprise
colors:
  surface: '#f8f9ff'
  surface-dim: '#d4dae7'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eef4ff'
  surface-container: '#e7eefb'
  surface-container-high: '#e2e8f5'
  surface-container-highest: '#dce3f0'
  on-surface: '#151c25'
  on-surface-variant: '#594138'
  inverse-surface: '#2a313b'
  inverse-on-surface: '#eaf1fe'
  outline: '#8d7166'
  outline-variant: '#e1bfb3'
  surface-tint: '#a63b00'
  primary: '#a63b00'
  on-primary: '#ffffff'
  primary-container: '#f26522'
  on-primary-container: '#4f1800'
  inverse-primary: '#ffb599'
  secondary: '#555f6d'
  on-secondary: '#ffffff'
  secondary-container: '#d6e0f1'
  on-secondary-container: '#596372'
  tertiary: '#006492'
  on-tertiary: '#ffffff'
  tertiary-container: '#009ade'
  on-tertiary-container: '#002d45'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#ffdbce'
  primary-fixed-dim: '#ffb599'
  on-primary-fixed: '#370e00'
  on-primary-fixed-variant: '#7f2b00'
  secondary-fixed: '#d9e3f4'
  secondary-fixed-dim: '#bdc7d8'
  on-secondary-fixed: '#121c28'
  on-secondary-fixed-variant: '#3e4755'
  tertiary-fixed: '#cae6ff'
  tertiary-fixed-dim: '#8cceff'
  on-tertiary-fixed: '#001e2f'
  on-tertiary-fixed-variant: '#004b6f'
  background: '#f8f9ff'
  on-background: '#151c25'
  surface-variant: '#dce3f0'
typography:
  h1:
    fontFamily: Inter
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  h2:
    fontFamily: Inter
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 38px
    letterSpacing: -0.01em
  h3:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 28px
  body-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-sm:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  gutter: 24px
  margin: 32px
  max_width: 1440px
---

## Brand & Style

This design system is built for high-performance enterprise environments where clarity, speed, and reliability are paramount. It adopts a **Corporate Modern** style, characterized by a refined balance of professional utility and a distinctive energetic pulse. 

The aesthetic is anchored by clean lines and generous whitespace to reduce cognitive load in data-heavy views. It utilizes a sophisticated interplay of neutral surfaces to establish a clear information hierarchy, while a singular, vibrant primary color signals action and brand identity without overwhelming the user experience. The resulting emotional response is one of confidence, precision, and modern efficiency.

## Colors

The palette is strictly curated to ensure professional gravity while maintaining a modern edge. 

- **Primary Orange (#F26522):** A rich, vibrant orange used for primary actions, active states, and critical brand touchpoints. It is calibrated to maintain high visibility against both white and light grey backgrounds.
- **The Grey Scale:** A multi-tiered grey system provides the structural foundation.
    - **Surfaces:** Use `#F9FAFB` for main application backgrounds and pure `#FFFFFF` for elevated cards and containers to create clear visual separation.
    - **Typography:** Deep charcoal (`#111827`) is used for headlines to ensure maximum readability, while slate grey (`#4B5563`) is used for secondary body text.
    - **Borders:** Subtle grey (`#E5E7EB`) defines boundaries without creating visual noise.

## Typography

This design system utilizes **Inter** exclusively to take advantage of its exceptional legibility and systematic design. The type scale is optimized for data density and hierarchical clarity.

Headlines use tighter letter spacing and heavier weights to command attention, while body copy maintains standard spacing for long-form readability. For enterprise contexts, specific attention is paid to the `label-md` and `label-sm` styles, which are designed for table headers, form labels, and metadata, ensuring that even the smallest text remains functional and accessible.

## Layout & Spacing

The design system employs a **Fluid Grid** model based on a 12-column system. It is designed to scale from compact laptop screens to ultra-wide monitors while maintaining optimal line lengths for data tables and text.

- **Rhythm:** A 4px baseline grid ensures consistent vertical alignment across all components.
- **Margins & Gutters:** Page margins are set to 32px to provide breathing room at the edges of the viewport, with 24px gutters between columns to maintain distinct separation of content modules.
- **Density:** In complex dashboard views, spacing can be reduced to the `sm` (8px) or `xs` (4px) increments to accommodate high-density information without sacrificing alignment.

## Elevation & Depth

Visual hierarchy is established through **Tonal Layers** supplemented by **Ambient Shadows**.

1.  **Level 0 (Base):** The main application background (`#F9FAFB`).
2.  **Level 1 (Card):** White surfaces (`#FFFFFF`) with a 1px border (`#E5E7EB`).
3.  **Level 2 (Raised):** Used for cards that require focus or hover states. These use a very soft, diffused shadow: `0px 4px 12px rgba(0, 0, 0, 0.05)`.
4.  **Level 3 (Overlay):** Used for modals and dropdowns. These use a more pronounced shadow to create distinct separation: `0px 12px 32px rgba(0, 0, 0, 0.1)`.

Shadows should always be neutral (black/grey-based) to maintain the professional tone and should never appear "heavy" or "muddy."

## Shapes

The design system uses a **Soft** shape language to bridge the gap between rigid corporate structures and modern accessibility. 

- **Standard Radius:** 4px (`0.25rem`) for buttons, input fields, and small components.
- **Container Radius:** 8px (`0.5rem`) for cards, modals, and large content sections.
- **Interactive States:** High-interaction elements like checkboxes use the standard 4px radius to feel precise, while avatars and status badges may use a full "pill" radius for immediate recognition.

## Components

- **Buttons:** Primary buttons use the Orange hex with white text. Secondary buttons use a light grey ghost style or a subtle border. Use 4px roundedness and 16px horizontal padding.
- **Input Fields:** Use a 1px border (`#E5E7EB`) with a 4px corner radius. On focus, the border shifts to the Primary Orange with a subtle 2px outer glow.
- **Cards:** Utilize the Level 1 elevation (white background, subtle border). Padding should default to `lg` (24px) for dashboard widgets.
- **Chips & Badges:** Use for status indicators. High-priority statuses use a light orange tint with dark orange text; neutral statuses use grey tints.
- **Data Tables:** These are the heart of the system. Use `body-sm` for row data and `label-md` for headers. Use subtle horizontal dividers only; avoid vertical lines to maintain a clean, modern look.
- **Navigation:** The side navigation uses a deep grey background or a very light grey surface with a Primary Orange "active" indicator (a vertical bar on the left edge of the active item).