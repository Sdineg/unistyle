FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# System dependencies for LibreOffice headless PDF conversion and Liberation Serif (Times New Roman metrics)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer-nogui \
    fonts-liberation \
    fonts-dejavu-core \
    fontconfig \
    libcairo2 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Map Times New Roman to Liberation Serif for accurate Cyrillic STO SGAU PDF previews
RUN mkdir -p /etc/fonts && printf '%s\n' \
    '<?xml version="1.0"?>' \
    '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">' \
    '<fontconfig>' \
    '  <alias>' \
    '    <family>Times New Roman</family>' \
    '    <prefer><family>Liberation Serif</family></prefer>' \
    '  </alias>' \
    '</fontconfig>' > /etc/fonts/local.conf && fc-cache -fv

COPY requirements.txt /app/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/requirements.txt

COPY . /app

# Run the application as an unprivileged system user. LibreOffice and the
# application use /tmp for their temporary profiles because the app user has
# no writable home directory; /app/storage stays writable for uploads/exports.
RUN sed -i 's/\r$//' /app/entrypoint.sh \
    && chmod +x /app/entrypoint.sh \
    && mkdir -p /app/storage \
    && groupadd --system app \
    && useradd --system --gid app --home-dir /tmp --shell /usr/sbin/nologin app \
    && chown -R app:app /app

ENV HOME=/tmp

USER app

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
