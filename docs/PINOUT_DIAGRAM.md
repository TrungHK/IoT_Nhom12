# BẢNG PHÂN BỔ CHÂN (PINOUT) ESP32-S3 DEVKITC-1 (N16R8) CHO HỆ THỐNG BÃI XE

Khớp với `firmware/include/pinout.h`. Đổi dây thì sửa file đó.

> [!WARNING]
> - Chân GPIO của ESP32-S3 chỉ chịu tối đa **3.3V**: cấp nguồn 3.3V cho cảm biến hồng ngoại để chân OUT không vượt mức này.
> - Hai servo SG90 tiêu thụ dòng lớn khi khởi động, **cần cấp nguồn 5V ngoài** và nối chung **GND** với ESP32-S3 để tránh reset vi điều khiển.

## 1. Màn hình LCD 16x2 (I2C, địa chỉ 0x27)
| Chân LCD | Chân ESP32-S3 |
| :--- | :--- |
| **SDA** | **GPIO 21** |
| **SCL** | **GPIO 9** |

## 2. Hai đầu đọc thẻ RC522 (SPI)
Hai đầu đọc dùng chung SCK, MISO, MOSI, RST; phân biệt bằng chân SDA/SS. **Chỉ cấp 3.3V.**

| Chân RC522 | Chân ESP32-S3 |
| :--- | :--- |
| **SCK** | **GPIO 18** (chung) |
| **MISO** | **GPIO 10** (chung) |
| **MOSI** | **GPIO 11** (chung) |
| **RST** | **GPIO 2** (chung) |
| **SDA / SS cổng vào** | **GPIO 5** |
| **SDA / SS cổng ra** | **GPIO 4** |

## 3. Hai servo SG90 (thanh chắn)
| Servo | Chân tín hiệu | Nguồn |
| :--- | :--- | :--- |
| **Cổng vào** | **GPIO 13** | 5V ngoài + GND chung |
| **Cổng ra** | **GPIO 12** | 5V ngoài + GND chung |

## 4. Nút bấm mở cổng dự phòng
Nối giữa chân GPIO và GND (dùng điện trở kéo lên bên trong). Bấm là mở, kể cả khi mất mạng.

| Nút | Chân ESP32-S3 |
| :--- | :--- |
| **Cổng vào** | **GPIO 17** |
| **Cổng ra** | **GPIO 8** |

## 5. Bốn cảm biến hồng ngoại (vị trí đỗ)
OUT xuống mức thấp khi có xe (đổi `IR_OCCUPIED_LEVEL` trong `config.h` nếu cảm biến hoạt động ngược lại).

| Vị trí | Chân OUT |
| :--- | :--- |
| **Ô số 1** | **GPIO 6** |
| **Ô số 2** | **GPIO 7** |
| **Ô số 3** | **GPIO 15** |
| **Ô số 4** | **GPIO 16** |
